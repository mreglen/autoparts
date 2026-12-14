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

    def test_update_ride_price(self):
        data = self.login_admin()
        headers = self.auth_headers(data["access_token"])

        resp = self.client.post("/api/evak/rides", json={
            "points": [
                {"address": "А", "lat": 55.76, "lon": 37.61, "kind": "start"},
                {"address": "Б", "lat": 55.89, "lon": 37.44, "kind": "end"},
            ],
            "distance_km": "25.0",
        }, headers=headers)
        self.assertEqual(resp.status_code, 200, resp.text)
        ride_id = resp.json()["id"]
        self.assertEqual(Decimal(resp.json()["price"]), Decimal("1250"))

        # правка цены активного рейса
        resp = self.client.patch(f"/api/evak/rides/{ride_id}", json={"price": "1500"}, headers=headers)
        self.assertEqual(resp.status_code, 200, resp.text)
        self.assertEqual(Decimal(resp.json()["price"]), Decimal("1500"))

        # пустое тело не затирает цену
        resp = self.client.patch(f"/api/evak/rides/{ride_id}", json={}, headers=headers)
        self.assertEqual(Decimal(resp.json()["price"]), Decimal("1500"))

        # null очищает цену
        resp = self.client.patch(f"/api/evak/rides/{ride_id}", json={"price": None}, headers=headers)
        self.assertIsNone(resp.json()["price"])

        # правка после завершения — разрешена
        self.client.post(f"/api/evak/rides/{ride_id}/finish", json={"status": "completed", "price": "1400"}, headers=headers)
        resp = self.client.patch(f"/api/evak/rides/{ride_id}", json={"price": "900"}, headers=headers)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(Decimal(resp.json()["price"]), Decimal("900"))

        # отменённый рейс править нельзя
        resp = self.client.post("/api/evak/rides", json={
            "points": [
                {"address": "А", "lat": 55.76, "lon": 37.61, "kind": "start"},
                {"address": "Б", "lat": 55.89, "lon": 37.44, "kind": "end"},
            ],
        }, headers=headers)
        ride2 = resp.json()["id"]
        self.client.post(f"/api/evak/rides/{ride2}/finish", json={"status": "cancelled"}, headers=headers)
        resp = self.client.patch(f"/api/evak/rides/{ride2}", json={"price": "500"}, headers=headers)
        self.assertEqual(resp.status_code, 400)

        resp = self.client.patch("/api/evak/rides/99999", json={"price": "500"}, headers=headers)
        self.assertEqual(resp.status_code, 404)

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

    def test_expenses_date_range_filter(self):
        data = self.login_admin()
        headers = self.auth_headers(data["access_token"])

        for amount, day in (("100", "2026-12-01T10:00:00"), ("200", "2026-12-05T10:00:00"), ("300", "2026-12-10T10:00:00")):
            resp = self.client.post("/api/evak/expenses", json={
                "category": "fuel", "amount": amount, "expense_date": day,
            }, headers=headers)
            self.assertEqual(resp.status_code, 200, resp.text)

        resp = self.client.get("/api/evak/expenses?date_from=2026-12-03T00:00:00&date_to=2026-12-06T00:00:00", headers=headers)
        self.assertEqual(resp.status_code, 200, resp.text)
        amounts = [Decimal(e["amount"]) for e in resp.json()]
        self.assertEqual(amounts, [Decimal("200")])

        resp = self.client.get("/api/evak/expenses?date_from=2026-12-03T00:00:00", headers=headers)
        self.assertEqual(len(resp.json()), 2)

    def test_clients_aggregation(self):
        data = self.login_admin()
        headers = self.auth_headers(data["access_token"])

        def make_ride(name, phone, car, price=None, finish=None):
            resp = self.client.post("/api/evak/rides", json={
                "points": [
                    {"address": "А", "lat": 55.0, "lon": 37.0, "kind": "start"},
                    {"address": "Б", "lat": 56.0, "lon": 38.0, "kind": "end"},
                ],
                "client_name": name, "client_phone": phone, "client_car": car,
                "price": price,
            }, headers=headers)
            self.assertEqual(resp.status_code, 200, resp.text)
            ride_id = resp.json()["id"]
            if finish:
                self.client.post(f"/api/evak/rides/{ride_id}/finish", json={"status": finish}, headers=headers)
            return ride_id

        make_ride("Иван", "+79001112233", "Kia Rio", price="1000", finish="completed")
        make_ride("Иван Петров", "+79001112233", "Kia Rio синий", price="1500", finish="completed")
        make_ride("Олег", None, "Ваз", price="700", finish="completed")
        make_ride(None, None, None, price="500", finish="completed")

        resp = self.client.get("/api/evak/clients", headers=headers)
        self.assertEqual(resp.status_code, 200, resp.text)
        clients = resp.json()
        self.assertEqual(len(clients), 2)

        ivan = next(c for c in clients if c["phone"] == "+79001112233")
        self.assertEqual(ivan["rides_count"], 2)
        self.assertEqual(ivan["completed_count"], 2)
        self.assertEqual(Decimal(ivan["total"]), Decimal("2500"))
        self.assertEqual(ivan["name"], "Иван Петров")
        self.assertEqual(ivan["car"], "Kia Rio синий")

        oleg = next(c for c in clients if c["name"] == "Олег")
        self.assertEqual(oleg["rides_count"], 1)
        self.assertEqual(Decimal(oleg["total"]), Decimal("700"))

    def test_delete_driver(self):
        data = self.login_admin()
        headers = self.auth_headers(data["access_token"])

        resp = self.client.post("/api/evak/drivers", json={
            "username": "driver_del", "password": "secret123", "first_name": "Пустой",
        }, headers=headers)
        self.assertEqual(resp.status_code, 200, resp.text)
        driver_id = resp.json()["id"]

        # без истории — удаляется
        resp = self.client.delete(f"/api/evak/drivers/{driver_id}", headers=headers)
        self.assertEqual(resp.status_code, 200, resp.text)
        resp = self.client.delete(f"/api/evak/drivers/{driver_id}", headers=headers)
        self.assertEqual(resp.status_code, 404)

        # с историей — 409
        resp = self.client.post("/api/evak/drivers", json={
            "username": "driver_hist", "password": "secret123", "first_name": "Опытный",
        }, headers=headers)
        driver2 = resp.json()["id"]
        login2 = self.client.post("/api/evak/auth/login", json={"username": "driver_hist", "password": "secret123"})
        h2 = self.auth_headers(login2.json()["access_token"])
        self.client.post("/api/evak/rides", json={
            "points": [
                {"address": "А", "lat": 55.0, "lon": 37.0, "kind": "start"},
                {"address": "Б", "lat": 56.0, "lon": 38.0, "kind": "end"},
            ],
        }, headers=h2)
        resp = self.client.delete(f"/api/evak/drivers/{driver2}", headers=headers)
        self.assertEqual(resp.status_code, 409)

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

    def _mock_resp(self, payload):
        from unittest.mock import MagicMock
        resp = MagicMock()
        resp.json.return_value = payload
        resp.raise_for_status.return_value = None
        return resp

    def _clear_geo_caches(self):
        evak_geo._suggest_cache.clear()
        evak_geo._route_cache.clear()

    def test_route_geocodes_points_without_coords(self):
        from unittest.mock import patch
        self._clear_geo_caches()
        data = self.login_admin()
        headers = self.auth_headers(data["access_token"])

        def fake_get(url, **kwargs):
            if "nominatim" in url:
                return self._mock_resp([{"lat": "59.93", "lon": "30.31", "display_name": "СПб"}])
            return self._mock_resp({"routes": [{"distance": 70500, "duration": 3600}]})

        with patch("app.routers.evak_geo.requests.get", side_effect=fake_get) as mock_get:
            resp = self.client.post("/api/evak/geo/route", headers=headers, json={"points": [
                {"address": "Москва", "lat": 55.75, "lon": 37.61, "kind": "start"},
                {"address": "Санкт-Петербург, Невский 1", "kind": "end"},
            ]})
            self.assertEqual(resp.status_code, 200, resp.text)
            body = resp.json()
            self.assertEqual(body["source"], "osrm")
            self.assertAlmostEqual(float(body["distance_km"]), 70.5, places=1)
            osrm_urls = [c.args[0] for c in mock_get.call_args_list if "osrm" in c.args[0] or "router.project" in c.args[0]]
            self.assertTrue(osrm_urls)
            self.assertIn("30.31,59.93", osrm_urls[0])

    def test_route_retries_osrm(self):
        from unittest.mock import patch
        self._clear_geo_caches()
        data = self.login_admin()
        headers = self.auth_headers(data["access_token"])
        calls = {"n": 0}

        def fake_get(url, **kwargs):
            calls["n"] += 1
            if calls["n"] == 1:
                raise ConnectionError("boom")
            return self._mock_resp({"routes": [{"distance": 10000, "duration": 600}]})

        with patch("app.routers.evak_geo.requests.get", side_effect=fake_get):
            resp = self.client.post("/api/evak/geo/route", headers=headers, json={"points": [
                {"address": "A", "lat": 55.0, "lon": 37.0, "kind": "start"},
                {"address": "B", "lat": 55.1, "lon": 37.1, "kind": "end"},
            ]})
            self.assertEqual(resp.status_code, 200, resp.text)
            self.assertEqual(resp.json()["source"], "osrm")
            self.assertGreaterEqual(calls["n"], 2)

    def test_route_fallback_cached_briefly(self):
        import time
        from unittest.mock import patch
        self._clear_geo_caches()
        data = self.login_admin()
        headers = self.auth_headers(data["access_token"])

        with patch("app.routers.evak_geo.requests.get", side_effect=ConnectionError("down")):
            resp = self.client.post("/api/evak/geo/route", headers=headers, json={"points": [
                {"address": "A", "lat": 55.0, "lon": 37.0, "kind": "start"},
                {"address": "B", "lat": 55.1, "lon": 37.1, "kind": "end"},
            ]})
            self.assertEqual(resp.status_code, 200, resp.text)
            self.assertEqual(resp.json()["source"], "fallback")
            entry = next(iter(evak_geo._route_cache.values()))
            ttl = entry[0] - time.time()
            self.assertLess(ttl, 3600)



    def test_update_ride_fields(self):
        data = self.login_admin()
        headers = self.auth_headers(data["access_token"])

        resp = self.client.post("/api/evak/rides", json={
            "points": [
                {"address": "А", "lat": 55.76, "lon": 37.61, "kind": "start"},
                {"address": "Б", "lat": 55.89, "lon": 37.44, "kind": "end"},
            ],
        }, headers=headers)
        self.assertEqual(resp.status_code, 200, resp.text)
        ride_id = resp.json()["id"]

        resp = self.client.patch(f"/api/evak/rides/{ride_id}", json={
            "client_name": "Иван", "client_phone": "+79001112233", "client_car": "Веста",
            "comment": "двор закрыт", "distance_km": "12.5", "price": "1500",
        }, headers=headers)
        self.assertEqual(resp.status_code, 200, resp.text)
        body = resp.json()
        self.assertEqual(body["client_name"], "Иван")
        self.assertEqual(body["client_phone"], "+79001112233")
        self.assertEqual(body["comment"], "двор закрыт")
        self.assertEqual(Decimal(body["distance_km"]), Decimal("12.5"))
        self.assertEqual(Decimal(body["price"]), Decimal("1500"))

        # пустая строка и null очищают поле
        resp = self.client.patch(f"/api/evak/rides/{ride_id}", json={"client_name": None, "comment": "  "}, headers=headers)
        self.assertEqual(resp.status_code, 200, resp.text)
        self.assertIsNone(resp.json()["client_name"])
        self.assertIsNone(resp.json()["comment"])

        # непереданные поля не трогаются
        resp = self.client.patch(f"/api/evak/rides/{ride_id}", json={}, headers=headers)
        self.assertEqual(resp.json()["client_phone"], "+79001112233")

    def test_create_expense_for_driver(self):
        """Админ может записать расход на водителя через driver_id."""
        data = self.login_admin()
        headers = self.auth_headers(data["access_token"])
        # создаём водителя
        resp = self.client.post("/api/evak/drivers", json={
            "username": "driver1", "password": "pass1234", "role": "driver",
        }, headers=headers)
        self.assertIn(resp.status_code, (200, 201), resp.text)
        driver_id = resp.json()["id"]

        resp = self.client.post("/api/evak/expenses", json={
            "category": "fuel", "amount": "1500", "driver_id": driver_id, "comment": "заправка",
        }, headers=headers)
        self.assertEqual(resp.status_code, 200, resp.text)
        self.assertEqual(resp.json()["driver_id"], driver_id)

        # без driver_id — расход на самого админа
        resp = self.client.post("/api/evak/expenses", json={"category": "wash", "amount": "300"}, headers=headers)
        self.assertEqual(resp.status_code, 200, resp.text)
        self.assertNotEqual(resp.json()["driver_id"], driver_id)



if __name__ == "__main__":
    unittest.main()


class StripPostcodesTest(unittest.TestCase):
    def test_strip_postcodes(self):
        from app.routers.evak_geo import strip_postcodes
        raw = '64, улица Индустрии, Веер, Уралмаш, Екатеринбург, Свердловская область, 620012, Россия'
        cleaned = strip_postcodes(raw)
        self.assertNotIn('620012', cleaned)
        self.assertIn('улица Индустрии', cleaned)
        self.assertIn('Россия', cleaned)
        # не удаляет номера домов и названия с цифрами
        self.assertIn('64', cleaned)
        self.assertEqual(strip_postcodes(''), '')
        self.assertEqual(strip_postcodes(None), '')
