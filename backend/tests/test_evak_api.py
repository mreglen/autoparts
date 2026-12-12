import unittest
from decimal import Decimal

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.core.auth import get_current_user
from app.core.security import get_password_hash
from app.db.database import get_db
from app.models.evak import EvakCompany, EvakExpense, EvakRide, EvakSsoToken, EvakTruck, EvakUser
from app.models.user import User
from app.routers import evak_api, evak_auth, evak_geo
from app.utils.evak_auth import decode_evak_token
from app.routers.evak_geo import haversine_km


def build_test_env():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    for model in (EvakCompany, EvakUser, EvakTruck, EvakRide, EvakExpense, EvakSsoToken):
        model.__table__.create(engine, checkfirst=True)
    try:
        User.__table__.create(engine, checkfirst=True)
    except Exception:
        pass
    TestingSession = sessionmaker(bind=engine, autocommit=False, autoflush=False)

    app = FastAPI()
    app.include_router(evak_auth.router, prefix="/api")
    app.include_router(evak_auth.sso_router, prefix="/api")
    app.include_router(evak_api.router, prefix="/api")
    app.include_router(evak_geo.router, prefix="/api")

    def override_get_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    return app, TestingSession


class EvakApiTests(unittest.TestCase):
    def setUp(self):
        self.app, self.Session = build_test_env()
        self.client = TestClient(self.app)
        from unittest.mock import patch
        from app.utils.rate_limit import RateLimitResult
        self._rl_patch = patch("app.routers.evak_auth.check_rate_limit", lambda **kwargs: RateLimitResult(allowed=True))
        self._rl_patch.start()
        self.addCleanup(self._rl_patch.stop)

    def create_sg_user(self, user_id=1, email="owner@test.ru", password="secret123"):
        db = self.Session()
        db.add(User(
            id=user_id,
            public_code=f"U{user_id:09d}"[:10],
            email=email,
            first_name="Иван",
            last_name="Петров",
            is_director=True,
            hashed_password=get_password_hash(password),
        ))
        db.commit()
        db.close()

    def login_admin(self, user_id=1, email="owner@test.ru", password="secret123"):
        self.create_sg_user(user_id=user_id, email=email, password=password)
        resp = self.client.post("/api/evak/auth/login", json={"username": email, "password": password})
        assert resp.status_code == 200, resp.text
        return resp.json()

    def auth_headers(self, token):
        return {"Authorization": f"Bearer {token}"}

    def test_admin_login_provisions_account(self):
        data = self.login_admin()
        self.assertEqual(data["user"]["role"], "admin")
        self.assertEqual(data["user"]["username"], "owner@test.ru")
        self.assertTrue(data["access_token"])

        resp = self.client.post("/api/evak/auth/login", json={"username": "owner@test.ru", "password": "secret123"})
        self.assertEqual(resp.status_code, 200)
        resp = self.client.post("/api/evak/auth/login", json={"username": "owner@test.ru", "password": "wrong"})
        self.assertEqual(resp.status_code, 401)

        resp = self.client.get("/api/evak/auth/me", headers=self.auth_headers(data["access_token"]))
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["username"], "owner@test.ru")

    def test_token_kind(self):
        data = self.login_admin()
        payload = decode_evak_token(data["access_token"])
        self.assertIsNotNone(payload)
        self.assertEqual(payload["kind"], "evak")
        self.assertEqual(payload["role"], "admin")
        self.assertIsNone(decode_evak_token("garbage"))

    def test_public_registration_removed(self):
        resp = self.client.post("/api/evak/auth/register-company", json={
            "company_name": "Другая", "username": "owner@test.ru", "password": "secret123",
        })
        self.assertEqual(resp.status_code, 404)

    def test_unlinked_legacy_admin_cannot_login(self):
        db = self.Session()
        company = EvakCompany(name="Старая компания")
        db.add(company)
        db.flush()
        db.add(EvakUser(
            company_id=company.id,
            username="legacy@test.ru",
            password_hash=get_password_hash("secret123"),
            role="admin",
            is_active=True,
        ))
        db.commit()
        db.close()

        resp = self.client.post("/api/evak/auth/login", json={"username": "legacy@test.ru", "password": "secret123"})
        self.assertEqual(resp.status_code, 401)

    def test_legacy_sso_admin_login_with_sg_email(self):
        self.create_sg_user(user_id=5, email="linked@test.ru", password="mainpass")
        db = self.Session()
        company = EvakCompany(name="Компания SSO")
        db.add(company)
        db.flush()
        db.add(EvakUser(
            company_id=company.id,
            username="sg5",
            password_hash=get_password_hash("random-old-password"),
            role="admin",
            linked_sg_user_id=5,
            is_active=True,
        ))
        db.commit()
        db.close()

        resp = self.client.post("/api/evak/auth/login", json={"username": "linked@test.ru", "password": "mainpass"})
        self.assertEqual(resp.status_code, 200, resp.text)
        self.assertEqual(resp.json()["user"]["username"], "linked@test.ru")

    def test_driver_crud_and_role_protection(self):
        data = self.login_admin()
        headers = self.auth_headers(data["access_token"])

        resp = self.client.post("/api/evak/drivers", json={
            "username": "owner@test.ru", "password": "driverpass",
        }, headers=headers)
        self.assertEqual(resp.status_code, 400)

        resp = self.client.post("/api/evak/drivers", json={
            "username": "driver1", "password": "driverpass", "first_name": "Сергей",
        }, headers=headers)
        self.assertEqual(resp.status_code, 200, resp.text)
        driver_id = resp.json()["id"]
        self.assertEqual(resp.json()["role"], "driver")

        resp = self.client.post("/api/evak/trucks", json={
            "plate_number": "а123вс77", "model": "ГАЗель Next", "driver_user_id": driver_id,
        }, headers=headers)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["plate_number"], "А123ВС77")
        truck_id = resp.json()["id"]

        driver_login = self.client.post("/api/evak/auth/login", json={"username": "driver1", "password": "driverpass"})
        driver_headers = self.auth_headers(driver_login.json()["access_token"])

        resp = self.client.get("/api/evak/drivers", headers=driver_headers)
        self.assertEqual(resp.status_code, 403)
        resp = self.client.get("/api/evak/trucks", headers=driver_headers)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()[0]["driver_name"], "Сергей")

        resp = self.client.patch(f"/api/evak/trucks/{truck_id}", json={"model": "ГАЗель NN"}, headers=headers)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["driver_user_id"], driver_id)

    def test_ride_lifecycle_and_price_from_tariff(self):
        data = self.login_admin()
        headers = self.auth_headers(data["access_token"])

        resp = self.client.post("/api/evak/rides", json={
            "points": [
                {"address": "Москва, Тверская 1", "lat": 55.76, "lon": 37.61, "kind": "start"},
                {"address": "Химки", "lat": 55.89, "lon": 37.44, "kind": "end"},
            ],
            "client_name": "Андрей", "client_phone": "+79161234567", "client_car": "Kia Rio",
            "distance_km": "25.0", "duration_min": 40,
        }, headers=headers)
        self.assertEqual(resp.status_code, 200, resp.text)
        ride = resp.json()
        self.assertEqual(ride["status"], "active")
        self.assertEqual(Decimal(ride["price"]), Decimal("1250"))
        ride_id = ride["id"]

        resp = self.client.get("/api/evak/rides/active/current", headers=headers)
        self.assertEqual(resp.json()["id"], ride_id)

        resp = self.client.post(f"/api/evak/rides/{ride_id}/finish", json={"status": "completed"}, headers=headers)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["status"], "completed")

        resp = self.client.get("/api/evak/rides/active/current", headers=headers)
        self.assertIsNone(resp.json())

    def test_expenses_and_dashboard(self):
        data = self.login_admin()
        headers = self.auth_headers(data["access_token"])

        ride_resp = self.client.post("/api/evak/rides", json={
            "points": [
                {"address": "A", "lat": 55.0, "lon": 37.0, "kind": "start"},
                {"address": "B", "lat": 56.0, "lon": 38.0, "kind": "end"},
            ],
            "distance_km": "100.0", "price": "5000",
        }, headers=headers)
        ride_id = ride_resp.json()["id"]

        resp = self.client.post("/api/evak/expenses", json={
            "category": "fuel", "amount": "2600", "comment": "АИ-95",
        }, headers=headers)
        self.assertEqual(resp.status_code, 200, resp.text)
        expense_id = resp.json()["id"]

        resp = self.client.post("/api/evak/expenses", json={
            "category": "bogus", "amount": "100",
        }, headers=headers)
        self.assertEqual(resp.status_code, 400)

        resp = self.client.get("/api/evak/dashboard?period=month", headers=headers)
        self.assertEqual(resp.status_code, 200)
        dash = resp.json()
        self.assertEqual(Decimal(dash["revenue"]), Decimal("0"))
        self.assertEqual(dash["active_count"], 1)

        self.client.post(f"/api/evak/rides/{ride_id}/finish", json={"status": "completed"}, headers=headers)
        dash = self.client.get("/api/evak/dashboard?period=month", headers=headers).json()
        self.assertEqual(Decimal(dash["revenue"]), Decimal("5000"))
        self.assertEqual(Decimal(dash["expenses_total"]), Decimal("2600"))
        self.assertEqual(Decimal(dash["profit"]), Decimal("2400"))
        self.assertEqual(dash["rides_count"], 1)
        self.assertEqual(dash["active_count"], 0)

        resp = self.client.get("/api/evak/history", headers=headers)
        self.assertEqual(resp.status_code, 200)
        kinds = [item["kind"] for item in resp.json()]
        self.assertIn("expense", kinds)
        self.assertIn("ride_completed", kinds)

        resp = self.client.delete(f"/api/evak/expenses/{expense_id}", headers=headers)
        self.assertEqual(resp.status_code, 200)

    def test_company_isolation(self):
        first = self.login_admin(user_id=1, email="owner1@test.ru")
        second = self.login_admin(user_id=2, email="owner2@test.ru")
        h1 = self.auth_headers(first["access_token"])
        h2 = self.auth_headers(second["access_token"])

        self.client.post("/api/evak/expenses", json={"category": "fuel", "amount": "100"}, headers=h1)
        resp = self.client.get("/api/evak/expenses", headers=h2)
        self.assertEqual(resp.json(), [])

    def test_driver_sees_only_own_rides(self):
        data = self.login_admin()
        headers = self.auth_headers(data["access_token"])
        self.client.post("/api/evak/drivers", json={"username": "drv1", "password": "driverpass"}, headers=headers)
        self.client.post("/api/evak/drivers", json={"username": "drv2", "password": "driverpass"}, headers=headers)

        d1 = self.client.post("/api/evak/auth/login", json={"username": "drv1", "password": "driverpass"}).json()
        d2 = self.client.post("/api/evak/auth/login", json={"username": "drv2", "password": "driverpass"}).json()
        h1 = self.auth_headers(d1["access_token"])
        h2 = self.auth_headers(d2["access_token"])

        self.client.post("/api/evak/rides", json={
            "points": [{"address": "A", "lat": 1, "lon": 1, "kind": "start"}, {"address": "B", "lat": 2, "lon": 2, "kind": "end"}],
        }, headers=h1)

        resp = self.client.get("/api/evak/rides", headers=h2)
        self.assertEqual(resp.json(), [])
        resp = self.client.get("/api/evak/rides", headers=headers)
        self.assertEqual(len(resp.json()), 1)

    def test_sso_flow(self):
        sg_user_stub = type("U", (), {"id": 777, "is_director": True, "is_admin": False,
                                      "organization_id": "org1", "organization": type("O", (), {"name": "Автосервис Тест"})(),
                                      "first_name": "Директор", "last_name": "Тестов", "phone": None})()
        self.app.dependency_overrides[get_current_user] = lambda: sg_user_stub

        resp = self.client.post("/api/evak/sso/mint")
        self.assertEqual(resp.status_code, 200, resp.text)
        token = resp.json()["token"]
        self.assertIn("/эвакуатор/sso?token=", resp.json()["sso_url"])

        db = self.Session()
        db.add(User(id=777, public_code="TST777", email="director@test.ru", first_name="Директор", last_name="Тестов", is_director=True, hashed_password=get_password_hash("directorpass")))
        db.commit()
        db.close()

        resp = self.client.post("/api/evak/sso/exchange", json={"token": token})
        self.assertEqual(resp.status_code, 200, resp.text)
        data = resp.json()
        self.assertEqual(data["user"]["role"], "admin")
        self.assertEqual(data["user"]["username"], "director@test.ru")
        self.assertEqual(data["user"]["company_name"], "Автосервис Тест")

        resp = self.client.post("/api/evak/auth/login", json={"username": "director@test.ru", "password": "directorpass"})
        self.assertEqual(resp.status_code, 200, resp.text)
        resp = self.client.post("/api/evak/auth/login", json={"username": "director@test.ru", "password": "wrong"})
        self.assertEqual(resp.status_code, 401)

        db = self.Session()
        sg_user = db.query(User).filter(User.id == 777).first()
        sg_user.hashed_password = get_password_hash("newpass")
        db.commit()
        db.close()
        resp = self.client.post("/api/evak/auth/login", json={"username": "director@test.ru", "password": "directorpass"})
        self.assertEqual(resp.status_code, 401)
        resp = self.client.post("/api/evak/auth/login", json={"username": "director@test.ru", "password": "newpass"})
        self.assertEqual(resp.status_code, 200)

        resp = self.client.post("/api/evak/sso/exchange", json={"token": token})
        self.assertEqual(resp.status_code, 401)

        resp = self.client.post("/api/evak/sso/mint")
        token2 = resp.json()["token"]
        resp = self.client.post("/api/evak/sso/exchange", json={"token": token2})
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["user"]["company_name"], "Автосервис Тест")

    def test_haversine(self):
        km = haversine_km(55.75, 37.61, 59.93, 30.31)
        self.assertGreater(km, 600)
        self.assertLess(km, 700)


if __name__ == "__main__":
    unittest.main()
