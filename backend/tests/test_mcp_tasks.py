import base64
import hashlib
import tempfile
import unittest
from pathlib import Path

from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

from app.models.mcp_tasks import McpUser
from app.services.mcp_task_service import create_mcp_user, create_task, find_mcp_user_by_token, list_tasks, mcp_actor, serialize_task, update_task
from app.services.mcp_task_attachment_service import finish_upload, read_attachment_chunk, save_chunk, start_upload
import app.services.mcp_task_attachment_service as att


class McpTasksTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine('sqlite:///:memory:')
        with self.engine.begin() as c:
            c.execute(text('CREATE TABLE users (id INTEGER PRIMARY KEY, email VARCHAR(255), first_name VARCHAR(100), last_name VARCHAR(100))'))
            c.execute(text('CREATE TABLE mcp_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name VARCHAR(200) UNIQUE NOT NULL, token_hash VARCHAR(64) UNIQUE NOT NULL, token_prefix VARCHAR(24) NOT NULL, is_active BOOLEAN NOT NULL DEFAULT 1, created_by_admin_id INTEGER, last_used_at DATETIME, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP, revoked_at DATETIME)'))
            c.execute(text("CREATE TABLE dev_tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, title VARCHAR(300) NOT NULL, goals TEXT NOT NULL, description TEXT NOT NULL, expected_result TEXT NOT NULL, status VARCHAR(20) NOT NULL DEFAULT 'pending', created_by_type VARCHAR(10) NOT NULL, created_by_admin_id INTEGER, created_by_mcp_user_id INTEGER, created_by_label VARCHAR(255) NOT NULL, due_date DATE, priority VARCHAR(10) NOT NULL DEFAULT 'medium', tags TEXT NOT NULL DEFAULT '[]', assignee_label VARCHAR(255), assignee_mcp_user_id INTEGER, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP, status_changed_at DATETIME DEFAULT CURRENT_TIMESTAMP)"))
            c.execute(text('CREATE TABLE dev_task_attachments (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER NOT NULL, original_filename VARCHAR(255) NOT NULL, stored_filename VARCHAR(128) NOT NULL, content_type VARCHAR(120) NOT NULL, size_bytes INTEGER NOT NULL, sha256 VARCHAR(64) NOT NULL, storage_path VARCHAR(512) NOT NULL, uploaded_by_type VARCHAR(10) NOT NULL, uploaded_by_admin_id INTEGER, uploaded_by_mcp_user_id INTEGER, uploaded_by_label VARCHAR(255) NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)'))
            c.execute(text("CREATE TABLE mcp_task_upload_sessions (id VARCHAR(36) PRIMARY KEY, task_id INTEGER NOT NULL, mcp_user_id INTEGER NOT NULL, filename VARCHAR(255) NOT NULL, content_type VARCHAR(120) NOT NULL, size_bytes INTEGER NOT NULL, chunk_size INTEGER NOT NULL, total_chunks INTEGER NOT NULL, received_chunks INTEGER NOT NULL DEFAULT 0, sha256 VARCHAR(64), status VARCHAR(20) NOT NULL DEFAULT 'active', temp_dir VARCHAR(512) NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, expires_at DATETIME NOT NULL, completed_at DATETIME)"))
        self.db = sessionmaker(bind=self.engine, expire_on_commit=False)()
        self.tmp = tempfile.TemporaryDirectory()
        att.ATTACHMENTS_ROOT = Path(self.tmp.name) / 'attachments'
        att.UPLOADS_ROOT = Path(self.tmp.name) / 'uploads'
        self.mcp, self.token = create_mcp_user(self.db, 'devin', None)
        self.actor = mcp_actor(self.mcp)

    def tearDown(self):
        self.db.close(); self.engine.dispose(); self.tmp.cleanup()

    def test_task_crud_and_public_id(self):
        task = create_task(self.db, self.actor, title='T', goals='G', description='D', expected_result='R')
        out = serialize_task(task)
        self.assertEqual(out.id, f'svg-{task.id}')
        self.assertEqual(out.status, 'pending')
        update_task(self.db, out.id, status='in_progress', title='T2')
        data = list_tasks(self.db, status='in_progress', query='T2')
        self.assertEqual(data.total, 1)
        self.assertEqual(data.counts['in_progress'], 1)

    def test_token_verification(self):
        found = find_mcp_user_by_token(self.db, self.token)
        self.assertIsNotNone(found)
        self.assertNotEqual(self.mcp.token_hash, self.token)
        self.assertIsNone(find_mcp_user_by_token(self.db, 'bad-token'))

    def test_chunked_attachment(self):
        task = create_task(self.db, self.actor, title='T', goals='G', description='D', expected_result='R')
        content = b'abc' * 1000
        digest = hashlib.sha256(content).hexdigest()
        sess = start_upload(self.db, task, self.mcp, filename='doc.txt', size_bytes=len(content), content_type='text/plain', sha256=digest)
        save_chunk(self.db, sess.id, 0, base64.b64encode(content).decode())
        row = finish_upload(self.db, sess.id)
        self.assertEqual(row.sha256, digest)
        data, total, last = read_attachment_chunk(row, 0)
        self.assertEqual(data, content)
        self.assertEqual(total, 1)
        self.assertTrue(last)

    def test_update_rejects_empty_required_fields(self):
        task = create_task(self.db, self.actor, title='T', goals='G', description='D', expected_result='R')
        with self.assertRaises(ValueError):
            update_task(self.db, f'svg-{task.id}', title='   ')

    def test_extended_fields_and_assignee_resolution(self):
        task = create_task(
            self.db, self.actor, title='T', goals='G', description='D', expected_result='R',
            priority='high', tags=[' Bug ', 'MOBILE', 'bug'], assignee='devin', due_date='2030-01-15',
        )
        out = serialize_task(task)
        self.assertEqual(out.priority, 'high')
        self.assertEqual(out.tags, ['bug', 'mobile'])
        self.assertEqual(out.assignee_label, 'devin')
        self.assertEqual(task.assignee_mcp_user_id, self.mcp.id)
        self.assertEqual(str(out.due_date), '2030-01-15')
        self.assertFalse(out.is_overdue)

        out = serialize_task(update_task(self.db, out.id, assignee='free text name'))
        self.assertEqual(out.assignee_label, 'free text name')
        self.assertIsNone(update_task(self.db, out.id, assignee='').assignee_label)
        self.assertIsNone(update_task(self.db, out.id, due_date=None).due_date)
        self.assertEqual(update_task(self.db, out.id, tags=[]).tags, [])

    def test_due_filters_and_overdue_flag(self):
        from datetime import date, timedelta
        today = date.today()
        overdue = create_task(self.db, self.actor, title='over', goals='G', description='D', expected_result='R', due_date=today - timedelta(days=1))
        create_task(self.db, self.actor, title='today', goals='G', description='D', expected_result='R', due_date=today)
        create_task(self.db, self.actor, title='later', goals='G', description='D', expected_result='R', due_date=today + timedelta(days=30))
        done_overdue = create_task(self.db, self.actor, title='done', goals='G', description='D', expected_result='R', due_date=today - timedelta(days=2))
        update_task(self.db, f'svg-{done_overdue.id}', status='done')

        self.assertTrue(serialize_task(overdue).is_overdue)
        self.assertFalse(serialize_task(done_overdue).is_overdue)
        self.assertEqual([t.title for t in list_tasks(self.db, due='overdue').tasks], ['over'])
        self.assertEqual([t.title for t in list_tasks(self.db, due='today').tasks], ['today'])
        self.assertEqual(list_tasks(self.db, due='week').total, 1)
        self.assertEqual(list_tasks(self.db, priority='medium').total, 4)

    def test_search_and_tag_assignee_filters(self):
        create_task(self.db, self.actor, title='front', goals='G', description='D', expected_result='R', tags=['ui'], assignee='devin')
        create_task(self.db, self.actor, title='back', goals='unique-goal-word', description='D', expected_result='R', priority='low')
        self.assertEqual(list_tasks(self.db, query='unique-goal-word').total, 1)
        self.assertEqual(list_tasks(self.db, tag='ui').total, 1)
        self.assertEqual(list_tasks(self.db, query='ui').total, 1)
        self.assertEqual(list_tasks(self.db, assignee='devin').total, 1)
        self.assertEqual(list_tasks(self.db, priority='low').total, 1)

    def test_invalid_priority_and_due_date_rejected(self):
        with self.assertRaises(ValueError):
            create_task(self.db, self.actor, title='T', goals='G', description='D', expected_result='R', priority='urgent')
        task = create_task(self.db, self.actor, title='T', goals='G', description='D', expected_result='R')
        with self.assertRaises(ValueError):
            update_task(self.db, f'svg-{task.id}', priority='urgent')
        with self.assertRaises(ValueError):
            update_task(self.db, f'svg-{task.id}', due_date='not-a-date')

    def test_upload_session_owner_is_enforced(self):
        other, _token = create_mcp_user(self.db, 'other', None)
        task = create_task(self.db, self.actor, title='T', goals='G', description='D', expected_result='R')
        sess = start_upload(self.db, task, self.mcp, filename='doc.txt', size_bytes=3, content_type='text/plain', sha256=None)
        with self.assertRaises(ValueError):
            save_chunk(self.db, sess.id, 0, base64.b64encode(b'abc').decode(), mcp_user_id=other.id)
        with self.assertRaises(ValueError):
            finish_upload(self.db, sess.id, mcp_user_id=other.id)



if __name__ == '__main__':
    unittest.main()
