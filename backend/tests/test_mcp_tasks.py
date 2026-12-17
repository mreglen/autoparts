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
            c.execute(text("CREATE TABLE dev_tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, title VARCHAR(300) NOT NULL, goals TEXT NOT NULL, description TEXT NOT NULL, expected_result TEXT NOT NULL, status VARCHAR(20) NOT NULL DEFAULT 'pending', created_by_type VARCHAR(10) NOT NULL, created_by_admin_id INTEGER, created_by_mcp_user_id INTEGER, created_by_label VARCHAR(255) NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP, status_changed_at DATETIME DEFAULT CURRENT_TIMESTAMP)"))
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
