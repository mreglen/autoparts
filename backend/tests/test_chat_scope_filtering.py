import sys
import types
import unittest
from unittest.mock import patch

if "fcntl" not in sys.modules:
    sys.modules["fcntl"] = types.ModuleType("fcntl")

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db.database import Base
from app.models.chat import Chat, ChatParticipant
from app.utils.chat_access import get_user_chats_query

_NO_AUTOSERVICE_PERM_ORGS = patch(
    "app.utils.chat_access._autoservice_org_ids_with_chat_permission",
    return_value=[],
)


class ChatScopeFilteringTests(unittest.TestCase):
    """Разделение выдачи чатов по пространствам (продавец/автосервис/личное)."""

    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(
            bind=self.engine,
            tables=[Chat.__table__, ChatParticipant.__table__],
        )
        self.Session = sessionmaker(bind=self.engine)
        self.db = self.Session()

        def _chat(cid, chat_type, buyer=None, seller=None, org=None, participants=()):
            c = Chat(
                id=cid,
                chat_type=chat_type,
                buyer_id=buyer,
                seller_id=seller,
                organization_id=org,
                is_active=True,
            )
            self.db.add(c)
            for uid in participants:
                self.db.add(ChatParticipant(chat_id=cid, user_id=uid))
            return c

        _chat(1, "direct", buyer=1, seller=2)                       # я покупатель
        _chat(2, "direct", buyer=4, seller=1)                       # я продавец
        _chat(3, "autoservice", buyer=1, org="org-auto")            # я клиент автосервиса
        _chat(4, "autoservice", buyer=4, org="org-auto")            # чужой клиентский чат той же орг
        _chat(5, "organization", org="org-auto", participants=(1, 4))
        _chat(6, "sellers", participants=(1,))
        _chat(7, "custom", participants=(1,))
        _chat(8, "custom", participants=(4,))
        self.db.commit()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def _ids(self, user_id, scope=None, perm_org_ids=()):
        with patch(
            "app.utils.chat_access._autoservice_org_ids_with_chat_permission",
            return_value=list(perm_org_ids),
        ):
            return {
                row.id
                for row in get_user_chats_query(self.db, user_id, scope=scope).all()
            }

    def test_unscoped_returns_participant_and_direct_chats(self):
        self.assertEqual(self._ids(1), {1, 2, 5, 6, 7})

    def test_seller_scope_excludes_autoservice_chats(self):
        self.assertEqual(self._ids(1, scope="seller"), {1, 2, 5, 6, 7})
        self.assertNotIn(3, self._ids(1, scope="seller"))

    def test_autoservice_scope_excludes_seller_side_chats(self):
        ids = self._ids(1, scope="autoservice")
        # direct-as-seller, sellers-чат и чужие клиентские чаты недоступны
        self.assertEqual(ids, {1, 3, 5, 7})
        self.assertNotIn(2, ids)
        self.assertNotIn(4, ids)
        self.assertNotIn(6, ids)

    def test_buyer_scope_returns_only_personal_chats(self):
        ids = self._ids(1, scope="buyer")
        # direct-as-buyer, autoservice-as-client, custom-участие; рабочих чатов нет
        self.assertEqual(ids, {1, 3, 7})

    def test_staff_autoservice_scope_shows_org_client_chats(self):
        # сотрудник с правом видит все autoservice-чаты своей орг, но не чужие direct
        ids = self._ids(3, scope="autoservice", perm_org_ids=["org-auto"])
        self.assertEqual(ids, {3, 4})

    def test_staff_seller_scope_hides_autoservice_org_chats(self):
        ids = self._ids(3, scope="seller", perm_org_ids=["org-auto"])
        self.assertNotIn(3, ids)
        self.assertNotIn(4, ids)

    def test_staff_buyer_scope_hides_work_chats(self):
        self.assertEqual(self._ids(3, scope="buyer", perm_org_ids=["org-auto"]), set())

    def test_unknown_scope_behaves_like_unscoped(self):
        self.assertEqual(self._ids(1, scope="bogus"), self._ids(1))


if __name__ == "__main__":
    unittest.main()
