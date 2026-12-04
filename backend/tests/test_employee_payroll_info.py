"""get_employee_payroll_info: накопительный баланс для процентных сотрудников.

Регрессия: начисления штампуются месяцем работ (min(scheduled_end_at,
status_completed_at)), а форма расхода искала их строго внутри месяца
расхода — заказ, закрытый позже плановой даты конца, пропадал из
«Начислено». Для percent/daily баланс считается накопительно до конца
выбранного месяца; для fixed — оклад и выплаты за месяц.
"""
import sys
import types
import unittest
from datetime import datetime
from decimal import Decimal
from unittest.mock import patch

if "fcntl" not in sys.modules:
    sys.modules["fcntl"] = types.ModuleType("fcntl")

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.dialects import postgresql as pg
from sqlalchemy.pool import StaticPool


@compiles(pg.JSONB, "sqlite")
def _jsonb_sqlite(element, compiler, **kw):
    return "JSON"


@compiles(pg.ARRAY, "sqlite")
def _array_sqlite(element, compiler, **kw):
    return "JSON"


@compiles(pg.INET, "sqlite")
def _inet_sqlite(element, compiler, **kw):
    return "VARCHAR(45)"


@compiles(pg.TSVECTOR, "sqlite")
def _tsvector_sqlite(element, compiler, **kw):
    return "TEXT"


@compiles(pg.DOUBLE_PRECISION, "sqlite")
def _dp_sqlite(element, compiler, **kw):
    return "FLOAT"


import app.models  # noqa: F401,E402
from app.db.database import Base  # noqa: E402
from app.models.autoservice_expense import AutoserviceExpense  # noqa: E402
from app.models.autoservice_payroll_accrual import AutoservicePayrollAccrual  # noqa: E402
from app.models.autoservice_service_employee import AutoserviceServiceEmployee  # noqa: E402
from app.models.organization import Organization  # noqa: E402
from app.models.user import User  # noqa: E402
from app.routers.autoservice_finance import get_employee_payroll_info  # noqa: E402


def _accrual(org, emp_id, order_id, amount, accrued_at):
    return AutoservicePayrollAccrual(
        organization_id=org,
        employee_id=emp_id,
        order_id=order_id,
        accrual_type="work_percent",
        amount=amount,
        accrued_at=accrued_at,
    )


def _expense(org, emp_id, amount, expense_date, is_deleted=False):
    return AutoserviceExpense(
        organization_id=org,
        type="salary",
        employee_id=emp_id,
        amount=amount,
        expense_date=expense_date,
        created_by_user_id=1,
        is_deleted=is_deleted,
    )


class EmployeePayrollInfoTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        for table in Base.metadata.sorted_tables:
            table.create(self.engine)
        Session = sessionmaker(bind=self.engine, expire_on_commit=False)
        self.db = Session()

        self.db.add(Organization(id="ORG1", name="Test Org"))
        self.user = User(
            id=1, public_code="U1", email="e@x.ru", first_name="T", last_name="U",
            is_employee=True, organization_id="ORG1",
        )
        self.db.add(self.user)
        self.db.add_all(
            [
                AutoserviceServiceEmployee(
                    id=1, organization_id="ORG1", name="Процент",
                    salary_type="percent_work", is_active=True,
                ),
                AutoserviceServiceEmployee(
                    id=2, organization_id="ORG1", name="Оклад",
                    salary_type="fixed", salary_amount=Decimal("50000"),
                    is_active=True,
                ),
            ]
        )
        self.db.commit()
        self._perm_patch = patch(
            "app.routers.autoservice_finance.require_any_autoservice_permission",
            return_value="ORG1",
        )
        self._perm_patch.start()

    def tearDown(self):
        self._perm_patch.stop()
        self.db.close()
        self.engine.dispose()

    def _info(self, employee_id, year, month):
        return get_employee_payroll_info(
            employee_id, year=year, month=month,
            db=self.db, current_user=self.user,
        )

    def test_percent_employee_counts_accruals_from_earlier_months(self):
        self.db.add_all(
            [
                _accrual("ORG1", 1, 10, Decimal("1000"), datetime(2026, 10, 20)),
                _accrual("ORG1", 1, 11, Decimal("500"), datetime(2026, 12, 5)),
                _expense("ORG1", 1, Decimal("300"), datetime(2026, 11, 15)),
            ]
        )
        self.db.commit()

        info = self._info(1, 2026, 12)
        self.assertEqual(info.total_accrued, Decimal("1500"))
        self.assertEqual(info.total_paid, Decimal("300"))
        self.assertEqual(info.remaining, Decimal("1200"))

    def test_percent_employee_excludes_future_accruals(self):
        self.db.add_all(
            [
                _accrual("ORG1", 1, 10, Decimal("1000"), datetime(2026, 12, 20)),
                _accrual("ORG1", 1, 11, Decimal("700"), datetime(2027, 1, 10)),
            ]
        )
        self.db.commit()

        info = self._info(1, 2026, 12)
        self.assertEqual(info.total_accrued, Decimal("1000"))
        self.assertEqual(info.remaining, Decimal("1000"))

    def test_fixed_employee_monthly_salary(self):
        self.db.add_all(
            [
                _expense("ORG1", 2, Decimal("25000"), datetime(2026, 12, 10)),
                _expense("ORG1", 2, Decimal("999"), datetime(2026, 11, 5)),
            ]
        )
        self.db.commit()

        info = self._info(2, 2026, 12)
        self.assertEqual(info.total_accrued, Decimal("50000"))
        self.assertEqual(info.total_paid, Decimal("25000"))
        self.assertEqual(info.remaining, Decimal("25000"))

    def test_deleted_expenses_not_counted(self):
        self.db.add_all(
            [
                _accrual("ORG1", 1, 10, Decimal("800"), datetime(2026, 12, 3)),
                _expense("ORG1", 1, Decimal("800"), datetime(2026, 12, 6), is_deleted=True),
            ]
        )
        self.db.commit()

        info = self._info(1, 2026, 12)
        self.assertEqual(info.total_paid, Decimal("0"))
        self.assertEqual(info.remaining, Decimal("800"))


if __name__ == "__main__":
    unittest.main()
