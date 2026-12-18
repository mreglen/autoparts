# -*- coding: utf-8 -*-
"""Seed realistic demo data for the Apple review account (apple@svoygarage.ru).

Runs inside backend/ with the production venv:
    cd /home/fast/autoparts/backend
    venv/bin/python seed_apple_demo.py

Idempotent: every section is skipped when its rows already exist for the org.
"""
import sys
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal

sys.path.insert(0, ".")

from app.db.database import SessionLocal
from app.core.security import get_password_hash
from app.utils.phone import normalize_to_storage_format
from app.utils.repair_order_number import allocate_repair_order_number
from app.services.repair_order_status_timestamps import record_repair_order_status_timestamp
from app.services.autoservice_vat import get_org_vat_rate
from app.services.autoservice_warehouse_service import ReceiptDocumentBatch
from app.services.autoservice_payment_service import allocate_autoservice_payment_number
from app.services.autoservice_payroll import accrue_order_payroll
from app.services.autoservice_order_economics import _order_grand_total
from app.services.organization_employee_service import _sync_legacy_service_employee, _upsert_payroll_term

from app.models.user import User
from app.models.organization import Organization
from app.models.autoservice_settings import AutoserviceSettings
from app.models.autoservice_work_zone import AutoserviceWorkZone
from app.models.autoservice_work import AutoserviceWork
from app.models.autoservice_client import AutoserviceClient
from app.models.garage_vehicle import GarageVehicle
from app.models.repair_order import (
    RepairOrder,
    RepairOrderWork,
    RepairOrderWorkExecutor,
    RepairOrderClientPart,
    RepairOrderShopPart,
    RepairOrderDelivery,
)
from app.models.inspection_booking import InspectionBooking
from app.models.autoservice_payment import AutoservicePayment
from app.models.autoservice_expense import AutoserviceExpense, AutoserviceExpenseArticle
from app.models.autoservice_contractor import AutoserviceContractor
from app.models.organization_employee import OrganizationEmployee
from app.models.notification import UserNotification

ORG = "TSTAPP"
EMAIL = "apple@svoygarage.ru"
PASSWORD = "TestPassword123!"

db = SessionLocal()

now = datetime.now()
now_utc = datetime.now(timezone.utc)


def dt(y, m, d, hh=0, mm=0):
    return datetime(y, m, d, hh, mm)


def report(msg):
    print(msg, flush=True)


# ---------------------------------------------------------------- user + org
user = db.query(User).filter(User.email == EMAIL).first()
assert user, f"user {EMAIL} not found"
assert user.organization_id == ORG, f"unexpected org {user.organization_id}"
UID = user.id

user.last_name = "Кузнецов"
user.first_name = "Алексей"
user.patronymic = "Сергеевич"
user.is_employee = True
user.is_director = True
user.cabinet_autoservice_enabled = True
user.hashed_password = get_password_hash(PASSWORD)
report(f"user {UID}: renamed to Кузнецов Алексей Сергеевич, director, password reset")

org = db.query(Organization).filter(Organization.id == ORG).first()
org.name = 'Автосервис «Свой Гараж»'
org.address = "г. Екатеринбург, ул. Малахова, 24"
org.phone = "+73432001515"
org.director_name = "Кузнецов Алексей Сергеевич"
org.is_autoservice = True
report("org: renamed to Автосервис «Свой Гараж»")

self_card = (
    db.query(OrganizationEmployee)
    .filter(
        OrganizationEmployee.organization_id == ORG,
        OrganizationEmployee.user_id == UID,
    )
    .first()
)
if self_card:
    self_card.last_name = "Кузнецов"
    self_card.first_name = "Алексей"
    self_card.patronymic = "Сергеевич"
    self_card.position = "Директор"
    self_card.phone = user.phone
    report(f"employee card {self_card.id}: synced with user name")

db.flush()

# ------------------------------------------------------------------ settings
settings = (
    db.query(AutoserviceSettings)
    .filter(AutoserviceSettings.organization_id == ORG)
    .first()
)
if not settings:
    settings = AutoserviceSettings(organization_id=ORG)
    db.add(settings)
settings.lifts_count = 3
settings.vat_rate = Decimal("22")
settings.public_name = 'Автосервис «Свой Гараж»'
settings.public_description = (
    "Автосервис полного цикла: диагностика, ремонт, ТО и шиномонтаж. "
    "Работаем ежедневно с 9:00 до 20:00."
)
db.flush()
report("autoservice_settings: ok")

VAT = get_org_vat_rate(db, ORG)

# ----------------------------------------------------------------- work zones
ZONE_NAMES = ["Подъёмник 1", "Подъёмник 2", "Пост диагностики", "Шиномонтаж"]
zones = {}
for idx, name in enumerate(ZONE_NAMES, start=1):
    z = (
        db.query(AutoserviceWorkZone)
        .filter(
            AutoserviceWorkZone.organization_id == ORG,
            AutoserviceWorkZone.name == name,
        )
        .first()
    )
    if not z:
        z = AutoserviceWorkZone(
            organization_id=ORG, name=name, sort_order=idx, is_active=True
        )
        db.add(z)
        db.flush()
    zones[name] = z
report(f"work zones: {len(zones)}")

# ---------------------------------------------------------------- works catalog
WORK_DEFS = [
    ("Замена масла двигателя", 1500),
    ("Замена масляного фильтра", 300),
    ("Замена воздушного фильтра", 400),
    ("Замена салонного фильтра", 500),
    ("Замена тормозных колодок", 1800),
    ("Замена тормозных дисков", 2500),
    ("Диагностика ходовой части", 800),
    ("Регулировка развал-схождения", 2200),
    ("Шиномонтаж и балансировка (комплект)", 2400),
    ("Замена ремня ГРМ", 5500),
    ("Замена помпы", 3500),
    ("Замена свечей зажигания", 1200),
    ("Компьютерная диагностика двигателя", 1000),
    ("Замена аккумулятора", 600),
    ("Диагностика кондиционера", 1200),
]
works = {}
for idx, (name, price) in enumerate(WORK_DEFS, start=1):
    w = (
        db.query(AutoserviceWork)
        .filter(
            AutoserviceWork.organization_id == ORG,
            AutoserviceWork.name == name,
        )
        .first()
    )
    if not w:
        w = AutoserviceWork(
            organization_id=ORG,
            name=name,
            default_unit_price=Decimal(str(price)),
            sort_order=idx,
            is_active=True,
        )
        db.add(w)
        db.flush()
    works[name] = w
report(f"works catalog: {len(works)}")

# ------------------------------------------------------------------- employees
def add_employee(last, first, patr, position, phone, executor, hired):
    card = (
        db.query(OrganizationEmployee)
        .filter(
            OrganizationEmployee.organization_id == ORG,
            OrganizationEmployee.last_name == last,
            OrganizationEmployee.first_name == first,
        )
        .first()
    )
    if not card:
        card = OrganizationEmployee(
            organization_id=ORG,
            last_name=last,
            first_name=first,
            patronymic=patr,
            phone=normalize_to_storage_format(phone),
            position=position,
            is_active=True,
            account_status="no_account",
            hired_at=hired,
        )
        db.add(card)
        db.flush()
    card.position = position
    if executor and not card.is_service_executor:
        _upsert_payroll_term(db, card, "percent_work", Decimal("0"), Decimal("50"))
        _sync_legacy_service_employee(
            db, card, enabled=True,
            salary_type="percent_work", salary_amount=Decimal("0"), work_percent=Decimal("50"),
        )
        card.hired_at = card.hired_at or hired
        db.flush()
    return card

emp_mechanic = add_employee(
    "Смирнов", "Дмитрий", "Андреевич", "Механик", "+79021234511", True, dt(2025, 3, 10)
)
emp_diag = add_employee(
    "Соколов", "Игорь", "Викторович", "Механик-диагност", "+79021234512", True, dt(2025, 6, 1)
)
emp_admin = add_employee(
    "Волкова", "Ольга", "Петровна", "Приёмщик", "+79021234513", False, dt(2025, 4, 15)
)
report(f"employees: {emp_mechanic.id}, {emp_diag.id}, {emp_admin.id}")

# legacy executor ids for work assignment
MECH = emp_mechanic.legacy_service_employee_id
DIAG = emp_diag.legacy_service_employee_id

# ---------------------------------------------------------------------- clients
CLIENT_DEFS = [
    ("Иванов Иван Иванович", "+79959356025", "ivanov.ii@mail.ru", 0),
    ("Петров Пётр Петрович", "+79221458630", "petr.petrov@yandex.ru", 0),
    ("Смирнова Анна Владимировна", "+79045632589", "a.smirnova@gmail.com", 10),
    ("Козлов Дмитрий Андреевич", "+79821254578", None, 0),
    ("Волкова Елена Сергеевна", "+79088741236", "volkova.es@mail.ru", 0),
    ("Морозов Артём Николаевич", "+79526584713", None, 0),
    ("Соколова Марина Игоревна", "+79126874596", "sokolova.mi@inbox.ru", 0),
    ("Лебедев Сергей Павлович", "+79223658741", None, 5),
]
clients = {}
for name, phone, email, discount in CLIENT_DEFS:
    phone_n = normalize_to_storage_format(phone)
    c = (
        db.query(AutoserviceClient)
        .filter(
            AutoserviceClient.organization_id == ORG,
            AutoserviceClient.phone == phone_n,
        )
        .first()
    )
    if not c:
        c = AutoserviceClient(
            organization_id=ORG,
            name=name,
            phone=phone_n,
            email=email,
            person_type="individual",
            status="active",
            discount_percent=Decimal(str(discount)),
            source="staff",
            consented_at=now,
            created_by_user_id=UID,
        )
        db.add(c)
        db.flush()
    clients[name.split()[0]] = c

# client card for the demo user himself (client contour)
own_client = (
    db.query(AutoserviceClient)
    .filter(
        AutoserviceClient.organization_id == ORG,
        AutoserviceClient.user_id == UID,
    )
    .first()
)
if not own_client:
    own_client = AutoserviceClient(
        organization_id=ORG,
        user_id=UID,
        name="Кузнецов Алексей Сергеевич",
        phone=user.phone,
        person_type="individual",
        status="active",
        source="staff",
        consented_at=now,
        created_by_user_id=UID,
    )
    db.add(own_client)
    db.flush()
clients["Кузнецов"] = own_client
report(f"clients: {len(clients)}")

# --------------------------------------------------------------------- vehicles
VEHICLE_DEFS = [
    ("Иванов", "Toyota", "Camry", 2020, "Белый", "А123БВ77", "XV1BC3EK4J5021934", 52000, "Масло менять каждые 10 тыс. км"),
    ("Петров", "Kia", "Rio", 2019, "Красный", "В456ОК174", "XWEGH4A55KZ123456", 78000, None),
    ("Смирнова", "Hyundai", "Solaris", 2021, "Серебристый", "Е789МР96", "Z94C241BBLR342155", 34000, None),
    ("Козлов", "Lada", "Vesta", 2022, "Синий", "К234АС66", "XTAGFL110HY023456", 21000, None),
    ("Волкова", "Skoda", "Octavia", 2018, "Серый", "Т567НВ159", "TMBLE7NP5J7051234", 95000, "Просит звонить за час до приезда"),
    ("Морозов", "Nissan", "Qashqai", 2020, "Чёрный", "М891КХ177", "SJNFCAJ10U7456123", 64000, None),
    ("Соколова", "Volkswagen", "Polo", 2017, "Белый", "О333ВТ196", "XUUAU69A2HL098765", 110000, None),
    ("Лебедев", "Ford", "Focus", 2019, "Красный", "Р555УК66", "X9FMAXXEBFMJ45678", 83000, None),
    ("Кузнецов", "Mazda", "CX-5", 2021, "Синий", "С001АА66", "JMZKE2F6001045678", 47000, None),
]
vehicles = {}
for ckey, make, model, year, color, plate, vin, mileage, notes in VEHICLE_DEFS:
    v = (
        db.query(GarageVehicle)
        .filter(
            GarageVehicle.organization_id == ORG,
            GarageVehicle.client_id == clients[ckey].id,
            GarageVehicle.plate == plate,
        )
        .first()
    )
    if not v:
        v = GarageVehicle(
            organization_id=ORG,
            client_id=clients[ckey].id,
            make=make,
            model=model,
            year=year,
            color=color,
            plate=plate,
            vin=vin,
            mileage_km=mileage,
            notes=notes,
            source="manual",
        )
        db.add(v)
        db.flush()
    vehicles[ckey] = v
report(f"vehicles: {len(vehicles)}")

# --------------------------------------------------------------------- warehouse
from app.models.autoservice_warehouse import AutoserviceWarehouseItem

if (
    db.query(AutoserviceWarehouseItem)
    .filter(AutoserviceWarehouseItem.organization_id == ORG)
    .count()
    == 0
):
    batch = ReceiptDocumentBatch(db, org_id=ORG, user_id=UID)
    ITEM_DEFS = [
        ("Toyota", "04152-YZZA1", "Фильтр масляный Toyota", 6, 450),
        ("Mann", "W 914/2", "Фильтр масляный Mann", 4, 380),
        ("Liqui Moly", "7654", "Масло моторное 5W-30 (1 л)", 20, 800),
        ("NGK", "BKR6E-11", "Свеча зажигания NGK", 16, 380),
        ("Brembo", "P 23 077", "Колодки тормозные передние Brembo", 3, 2100),
        ("Bosch", "0 986 479 B20", "Диск тормозной передний Bosch", 4, 2600),
        ("Mann", "C 25 114", "Фильтр воздушный Mann", 5, 650),
        ("Mahle", "LA 293", "Фильтр салона Mahle", 7, 900),
        ("Gates", "5611XS", "Ремень ГРМ Gates", 2, 4800),
        ("Hepu", "P472", "Помпа Hepu", 2, 2900),
        ("Varta", "560 408 054", "Аккумулятор Varta Blue Dynamic 60 Ач", 2, 7500),
        ("Felix", "G12+", "Антифриз G12+ (-40°) 5 л", 4, 1400),
    ]
    for brand, article, name, qty, price in ITEM_DEFS:
        batch.add_manual(
            brand=brand, article=article, name=name,
            quantity=qty, unit_price=Decimal(str(price)),
            doc_date=date(2026, 12, 10),
        )
    batch.flush()
    report(f"warehouse: {len(ITEM_DEFS)} items + receipt doc")

# ------------------------------------------------------------------- contractors
CONTRACTOR_DEFS = [
    ("ИП Савельев Роман Геннадьевич", "+73431234567", "Автоэлектрика: проводка, генераторы, стартеры", "percent_work", 0, 15),
    ('ООО «Автосервис Плюс»', "+73431234568", "Специализация: диагностика и ремонт", "percent_work", 5000, 15),
]
for name, phone, note, stype, amount, pct in CONTRACTOR_DEFS:
    exists = (
        db.query(AutoserviceContractor)
        .filter(
            AutoserviceContractor.organization_id == ORG,
            AutoserviceContractor.name == name,
        )
        .first()
    )
    if not exists:
        db.add(
            AutoserviceContractor(
                organization_id=ORG,
                name=name,
                phone=phone,
                note=note,
                is_active=True,
                salary_type=stype,
                salary_amount=Decimal(str(amount)),
                work_percent=Decimal(str(pct)),
            )
        )
report("contractors: ok")

# --------------------------------------------------------------------- expenses
ARTICLE_NAMES = ["Аренда помещения", "Запчасти и материалы", "Коммунальные услуги"]
articles = {}
for name in ARTICLE_NAMES:
    a = (
        db.query(AutoserviceExpenseArticle)
        .filter(
            AutoserviceExpenseArticle.organization_id == ORG,
            AutoserviceExpenseArticle.name == name,
        )
        .first()
    )
    if not a:
        a = AutoserviceExpenseArticle(organization_id=ORG, name=name)
        db.add(a)
        db.flush()
    articles[name] = a

if (
    db.query(AutoserviceExpense)
    .filter(AutoserviceExpense.organization_id == ORG)
    .count()
    == 0
):
    EXP_DEFS = [
        ("other", "Аренда помещения", 85000, dt(2026, 12, 5, 12), "Аренда боксов за декабрь", None),
        ("other", "Запчасти и материалы", 15000, dt(2026, 12, 12, 15), "Закуп расходников у дистрибьютора", None),
        ("salary", None, 45000, dt(2026, 12, 10, 18), "Зарплата за ноябрь", MECH),
    ]
    for etype, art, amount, edate, desc, emp_id in EXP_DEFS:
        db.add(
            AutoserviceExpense(
                organization_id=ORG,
                type=etype,
                article_id=articles[art].id if art else None,
                amount=Decimal(str(amount)),
                expense_date=edate,
                description=desc,
                employee_id=emp_id,
                created_by_user_id=UID,
            )
        )
    report(f"expenses: {len(EXP_DEFS)}")

db.flush()

# ------------------------------------------------------------------ repair orders
def add_order(
    *,
    client_key,
    status,
    scheduled,
    end=None,
    zone=None,
    vehicle_key=None,
    works=(),
    parts=(),
    client_parts=(),
    deliveries=(),
    comment=None,
    staff_comment=None,
    mileage=None,
    discount=0,
    inspection_at=None,
    created=None,
    status_marks=(),
    payments=(),
):
    row = RepairOrder(
        organization_id=ORG,
        order_number=allocate_repair_order_number(db, ORG),
        client_id=clients[client_key].id,
        vehicle_id=vehicles[vehicle_key or client_key].id if (vehicle_key or client_key) in vehicles else None,
        client_comment=comment,
        staff_comment=staff_comment,
        work_zone_id=zones[zone].id if zone else None,
        scheduled_at=scheduled,
        scheduled_end_at=end,
        inspection_scheduled_at=inspection_at,
        mileage_km=mileage,
        accepted_by_user_id=UID,
        created_by_user_id=UID,
        status=status,
        vat_rate=VAT,
        discount_percent=Decimal(str(discount)),
        created_at=created or (scheduled - timedelta(days=2)),
    )
    db.add(row)
    db.flush()
    for idx, (title, qty, price, execs) in enumerate(works, start=1):
        cat = works_lookup.get(title)
        w = RepairOrderWork(
            order_id=row.id,
            position=idx,
            catalog_work_id=cat.id if cat else None,
            title=title,
            qty=qty,
            unit_price=Decimal(str(price)),
        )
        db.add(w)
        db.flush()
        for emp_id, pct in execs:
            db.add(
                RepairOrderWorkExecutor(
                    work_id=w.id, employee_id=emp_id, percent=Decimal(str(pct))
                )
            )
    for idx, (title, qty, price, brand, partnumber) in enumerate(parts, start=1):
        db.add(
            RepairOrderShopPart(
                order_id=row.id,
                position=idx,
                title=title,
                qty=Decimal(str(qty)),
                unit="pcs",
                unit_price=Decimal(str(price)),
                markup_percent=Decimal("20"),
                source="manual",
                brand=brand,
                partnumber=partnumber,
            )
        )
    for idx, title in enumerate(client_parts, start=1):
        db.add(
            RepairOrderClientPart(order_id=row.id, position=idx, title=title, qty=1, unit="pcs")
        )
    for idx, (title, price) in enumerate(deliveries, start=1):
        db.add(
            RepairOrderDelivery(
                order_id=row.id, position=idx, title=title, price=Decimal(str(price))
            )
        )
    db.flush()
    for st, at in status_marks:
        record_repair_order_status_timestamp(row, st, at=at)
    for method, amount, pay_dt in payments:
        db.add(
            AutoservicePayment(
                organization_id=ORG,
                repair_order_id=row.id,
                sequential_number=allocate_autoservice_payment_number(db, ORG),
                method=method,
                amount=Decimal(str(amount)),
                created_by_user_id=UID,
                created_at=pay_dt,
                paid_at=pay_dt,
            )
        )
    db.flush()
    if status == "completed":
        accrue_order_payroll(db, row, accrued_at=row.status_completed_at or end)
    db.flush()
    return row


works_lookup = {name: w for name, w in works.items()}

if db.query(RepairOrder).filter(RepairOrder.organization_id == ORG).count() == 0:
    add_order(
        client_key="Кузнецов",
        status="completed",
        scheduled=dt(2026, 11, 5, 10), end=dt(2026, 11, 5, 17),
        zone="Подъёмник 1",
        works=[("Замена масла двигателя", 1, 1500, [(MECH, 50)]),
               ("Замена масляного фильтра", 1, 300, [(MECH, 50)])],
        parts=[("Фильтр масляный Toyota", 1, 450, "Toyota", "04152-YZZA1"),
               ("Масло моторное 5W-30 (1 л)", 4, 800, "Liqui Moly", "7654")],
        comment="Плановое ТО, замена масла и фильтра",
        mileage=43500,
        created=dt(2026, 11, 3, 14),
        status_marks=[("pending", dt(2026, 11, 3, 14)), ("in_progress", dt(2026, 11, 5, 10)),
                      ("done", dt(2026, 11, 5, 16)), ("completed", dt(2026, 11, 5, 17))],
        payments=[("card", 6180, dt(2026, 11, 5, 17, 30))],
    )
    add_order(
        client_key="Иванов",
        status="completed",
        scheduled=dt(2026, 11, 20, 10), end=dt(2026, 11, 20, 18),
        zone="Подъёмник 1",
        works=[("Замена масла двигателя", 1, 1500, [(MECH, 50)]),
               ("Замена масляного фильтра", 1, 300, [(MECH, 50)]),
               ("Замена салонного фильтра", 1, 500, [(MECH, 50)])],
        parts=[("Фильтр масляный Toyota", 1, 450, "Toyota", "04152-YZZA1"),
               ("Фильтр салона Mahle", 1, 900, "Mahle", "LA 293"),
               ("Масло моторное 5W-30 (1 л)", 4, 800, "Liqui Moly", "7654")],
        comment="Замена масла и фильтров",
        mileage=48200,
        created=dt(2026, 11, 18, 11),
        status_marks=[("pending", dt(2026, 11, 18, 11)), ("in_progress", dt(2026, 11, 20, 10)),
                      ("done", dt(2026, 11, 20, 17)), ("completed", dt(2026, 11, 20, 18))],
        payments=[("cash", 7760, dt(2026, 11, 20, 18, 15))],
    )
    add_order(
        client_key="Смирнова",
        status="completed",
        scheduled=dt(2026, 12, 2, 11), end=dt(2026, 12, 2, 17),
        zone="Пост диагностики",
        works=[("Диагностика ходовой части", 1, 800, [(DIAG, 50)]),
               ("Регулировка развал-схождения", 1, 2200, [(DIAG, 50)])],
        comment="Уводит вправо на скорости",
        mileage=33500,
        discount=10,
        created=dt(2026, 11, 30, 16),
        status_marks=[("pending", dt(2026, 11, 30, 16)), ("in_progress", dt(2026, 12, 2, 11)),
                      ("done", dt(2026, 12, 2, 16)), ("completed", dt(2026, 12, 2, 17))],
        payments=[("card", 2700, dt(2026, 12, 2, 17, 20))],
    )
    add_order(
        client_key="Козлов",
        status="completed",
        scheduled=dt(2026, 12, 9, 9, 30), end=dt(2026, 12, 10, 18),
        zone="Подъёмник 2",
        works=[("Замена тормозных колодок", 1, 1800, [(MECH, 50)]),
               ("Замена тормозных дисков", 1, 2500, [(MECH, 50)])],
        parts=[("Колодки тормозные передние Brembo", 1, 2100, "Brembo", "P 23 077"),
               ("Диск тормозной передний Bosch", 2, 2600, "Bosch", "0 986 479 B20")],
        comment="Скрип при торможении",
        mileage=20900,
        created=dt(2026, 12, 7, 10),
        status_marks=[("pending", dt(2026, 12, 7, 10)), ("in_progress", dt(2026, 12, 9, 9, 30)),
                      ("done", dt(2026, 12, 10, 17)), ("completed", dt(2026, 12, 10, 18))],
        payments=[("card", 13060, dt(2026, 12, 10, 18, 5))],
    )
    add_order(
        client_key="Петров",
        status="cancelled",
        scheduled=dt(2026, 12, 15, 13), end=dt(2026, 12, 15, 17),
        zone="Шиномонтаж",
        works=[("Шиномонтаж и балансировка (комплект)", 1, 2400, [(MECH, 50)])],
        comment="Сезонная переобувка",
        staff_comment="Клиент отменил — уехал в командировку",
        created=dt(2026, 12, 13, 15),
        status_marks=[("pending", dt(2026, 12, 13, 15)), ("cancelled", dt(2026, 12, 15, 11))],
    )
    add_order(
        client_key="Иванов",
        status="done",
        scheduled=dt(2026, 12, 16, 10), end=dt(2026, 12, 16, 17),
        zone="Подъёмник 2",
        works=[("Замена салонного фильтра", 1, 500, [(MECH, 50)]),
               ("Диагностика кондиционера", 1, 1200, [(DIAG, 50)])],
        parts=[("Фильтр салона Mahle", 1, 900, "Mahle", "LA 293")],
        comment="Слабо дует кондиционер",
        mileage=51900,
        created=dt(2026, 12, 14, 9),
        status_marks=[("pending", dt(2026, 12, 14, 9)), ("in_progress", dt(2026, 12, 16, 10)),
                      ("done", dt(2026, 12, 16, 17))],
        payments=[("cash", 1500, dt(2026, 12, 16, 17, 40))],
    )
    add_order(
        client_key="Петров",
        status="in_progress",
        scheduled=dt(2026, 12, 17, 9), end=dt(2026, 12, 19, 15),
        zone="Подъёмник 1",
        works=[("Замена ремня ГРМ", 1, 5500, [(MECH, 50)]),
               ("Замена помпы", 1, 3500, [(MECH, 50)])],
        parts=[("Ремень ГРМ Gates", 1, 4800, "Gates", "5611XS"),
               ("Помпа Hepu", 1, 2900, "Hepu", "P472")],
        comment="Пробег подошёл к замене ГРМ",
        mileage=78000,
        inspection_at=dt(2026, 12, 16, 15),
        created=dt(2026, 12, 15, 12),
        status_marks=[("pending", dt(2026, 12, 15, 12)), ("in_progress", dt(2026, 12, 17, 9))],
    )
    add_order(
        client_key="Волкова",
        status="in_progress",
        scheduled=dt(2026, 12, 18, 9, 30), end=dt(2026, 12, 18, 18),
        zone="Пост диагностики",
        works=[("Компьютерная диагностика двигателя", 1, 1000, [(DIAG, 50)]),
               ("Замена свечей зажигания", 1, 1200, [(MECH, 50)])],
        parts=[("Свеча зажигания NGK", 4, 380, "NGK", "BKR6E-11")],
        comment="Check engine, троение на холостых",
        mileage=94800,
        created=dt(2026, 12, 17, 18),
        status_marks=[("pending", dt(2026, 12, 17, 18)), ("in_progress", dt(2026, 12, 18, 9, 30))],
    )
    add_order(
        client_key="Морозов",
        status="pending",
        scheduled=dt(2026, 12, 18, 14), end=dt(2026, 12, 19, 19),
        zone="Шиномонтаж",
        works=[("Шиномонтаж и балансировка (комплект)", 1, 2400, [(MECH, 50)])],
        comment="Переобувка на зиму",
        created=dt(2026, 12, 17, 11),
        status_marks=[("pending", dt(2026, 12, 17, 11))],
    )
    add_order(
        client_key="Соколова",
        status="pending",
        scheduled=dt(2026, 12, 19, 10), end=dt(2026, 12, 19, 16),
        zone="Подъёмник 2",
        works=[("Замена аккумулятора", 1, 600, [(MECH, 50)]),
               ("Замена тормозных колодок", 1, 1800, [(MECH, 50)])],
        parts=[("Колодки тормозные передние Brembo", 1, 2100, "Brembo", "P 23 077")],
        client_parts=["Аккумулятор Bosch S4 60 Ач (клиента)"],
        comment="Не заводится в мороз",
        created=dt(2026, 12, 18, 9),
        status_marks=[("pending", dt(2026, 12, 18, 9))],
    )
    add_order(
        client_key="Лебедев",
        status="pending",
        scheduled=dt(2026, 12, 21, 9), end=dt(2026, 12, 22, 18),
        zone="Подъёмник 1",
        works=[("Замена масла двигателя", 1, 1500, [(MECH, 50)]),
               ("Замена масляного фильтра", 1, 300, [(MECH, 50)]),
               ("Замена воздушного фильтра", 1, 400, [(MECH, 50)]),
               ("Замена свечей зажигания", 1, 1200, [(MECH, 50)])],
        parts=[("Фильтр масляный Mann", 1, 380, "Mann", "W 914/2"),
               ("Фильтр воздушный Mann", 1, 650, "Mann", "C 25 114"),
               ("Масло моторное 5W-30 (1 л)", 4, 800, "Liqui Moly", "7654"),
               ("Свеча зажигания NGK", 4, 380, "NGK", "BKR6E-11")],
        deliveries=[("Доставка запчастей", 500)],
        comment="ТО-4, полное обслуживание",
        mileage=83000,
        created=dt(2026, 12, 18, 10),
        status_marks=[("pending", dt(2026, 12, 18, 10))],
    )
    add_order(
        client_key="Смирнова",
        status="pending",
        scheduled=dt(2026, 12, 19, 12), end=dt(2026, 12, 20, 15),
        works=[("Замена тормозных колодок", 1, 1800, [(DIAG, 50)])],
        comment="Задние колодки на замену",
        created=dt(2026, 12, 18, 13),
        status_marks=[("pending", dt(2026, 12, 18, 13))],
    )
    add_order(
        client_key="Морозов",
        status="pending",
        scheduled=dt(2026, 12, 22, 10), end=dt(2026, 12, 23, 18),
        zone="Пост диагностики",
        works=[("Диагностика ходовой части", 1, 800, [(DIAG, 50)])],
        comment="Стук спереди на неровностях",
        created=dt(2026, 12, 18, 14),
        status_marks=[("pending", dt(2026, 12, 18, 14))],
    )
    report("repair orders: 13 created")

# ------------------------------------------------------------------- bookings
if db.query(InspectionBooking).filter(InspectionBooking.organization_id == ORG).count() == 0:
    BOOKING_DEFS = [
        dict(name="Гуляев Роман Андреевич", phone="+79991234501",
             d=date(2026, 12, 18), t=time(15, 0), make="Toyota", model="Corolla",
             status="confirmed", zone="Пост диагностики", source="site",
             notes="Стук в передней подвеске", created=dt(2026, 12, 17, 19)),
        dict(name="Козлов Дмитрий Андреевич", phone="+79821254578",
             d=date(2026, 12, 19), t=time(11, 0), make="Lada", model="Vesta",
             status="confirmed", zone="Подъёмник 2", source="staff",
             client="Козлов", vehicle="Козлов",
             notes="Осмотр перед установкой ГБО", created=dt(2026, 12, 17, 10)),
        dict(name="Акимова Ольга Викторовна", phone="+79991234503",
             d=date(2026, 12, 21), t=time(10, 30), make="Mazda", model="3",
             status="confirmed", zone="Пост диагностики", source="site",
             notes="Проверка автомобиля перед покупкой", created=dt(2026, 12, 18, 8)),
        dict(name="Тарасов Илья Дмитриевич", phone="+79991234504",
             d=date(2026, 12, 19), t=time(13, 0), make="Renault", model="Duster",
             status="new", zone=None, source="site",
             notes="Журчание при запуске", created=dt(2026, 12, 18, 12)),
        dict(name="Соколова Марина Игоревна", phone="+79126874596",
             d=date(2026, 12, 22), t=time(16, 0), make="Volkswagen", model="Polo",
             status="new", zone=None, source="client",
             client="Соколова", vehicle="Соколова",
             notes=None, created=dt(2026, 12, 18, 14)),
        dict(name="Белов Андрей Павлович", phone="+79991234506",
             d=date(2026, 12, 17), t=time(10, 0), make="Lada", model="Granta",
             status="cancelled", zone="Шиномонтаж", source="site",
             notes="Клиент перезвонит позже", created=dt(2026, 12, 16, 9)),
        dict(name="Новиков Павел Сергеевич", phone="+79991234507",
             d=date(2026, 12, 10), t=time(12, 0), make="Kia", model="Cerato",
             status="processed", zone="Пост диагностики", source="site",
             notes="Осмотр выполнен, выданы рекомендации", created=dt(2026, 12, 9, 15)),
    ]
    for b in BOOKING_DEFS:
        ckey = b.pop("client", None)
        vkey = b.pop("vehicle", None)
        db.add(
            InspectionBooking(
                organization_id=ORG,
                client_id=clients[ckey].id if ckey else None,
                garage_vehicle_id=vehicles[vkey].id if vkey else None,
                name=b["name"],
                phone=normalize_to_storage_format(b["phone"]),
                preferred_date=b["d"],
                preferred_time=b["t"],
                vehicle_make=b["make"],
                vehicle_model=b["model"],
                status=b["status"],
                source=b["source"],
                work_zone_id=zones[b["zone"]].id if b["zone"] else None,
                notes=b["notes"],
                created_by_user_id=UID if b["source"] == "staff" else None,
                created_at=b["created"],
            )
        )
    report(f"bookings: {len(BOOKING_DEFS)} created")

# ----------------------------------------------------------------- notifications
if (
    db.query(UserNotification)
    .filter(UserNotification.user_id == UID)
    .count()
    == 0
):
    NOTE_DEFS = [
        ("inspection_booking_new", "Новая запись на осмотр",
         "Гуляев Роман Андреевич — 18 декабря, 15:00, Toyota Corolla",
         "/autoservice/planner", False, 2),
        ("repair_order_status", "Заказ-наряд №8 взят в работу",
         "Skoda Octavia — компьютерная диагностика двигателя",
         "/autoservice/orders", True, 6),
        ("payment_received", "Поступление оплаты 13 060 ₽",
         "Заказ-наряд №4, Козлов Дмитрий Андреевич — оплата картой",
         "/autoservice/finance", False, 26),
    ]
    for etype, title, body, url, is_read, hours_ago in NOTE_DEFS:
        db.add(
            UserNotification(
                user_id=UID,
                event_type=etype,
                title=title,
                body=body,
                url=url,
                is_read=is_read,
                created_at=now_utc - timedelta(hours=hours_ago),
            )
        )
    report(f"notifications: {len(NOTE_DEFS)} created")

db.commit()

# --------------------------------------------------------------- verification
totals = {
    "clients": db.query(AutoserviceClient).filter(AutoserviceClient.organization_id == ORG).count(),
    "vehicles": db.query(GarageVehicle).filter(GarageVehicle.organization_id == ORG).count(),
    "orders": db.query(RepairOrder).filter(RepairOrder.organization_id == ORG).count(),
    "bookings": db.query(InspectionBooking).filter(InspectionBooking.organization_id == ORG).count(),
    "zones": db.query(AutoserviceWorkZone).filter(AutoserviceWorkZone.organization_id == ORG).count(),
    "works": db.query(AutoserviceWork).filter(AutoserviceWork.organization_id == ORG).count(),
    "payments": db.query(AutoservicePayment).filter(AutoservicePayment.organization_id == ORG).count(),
}
report(f"DONE: {totals}")
db.close()
