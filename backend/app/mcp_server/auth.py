from __future__ import annotations

from mcp.server.auth.provider import AccessToken, TokenVerifier

from app.db.database import SessionLocal
from app.services.mcp_task_service import find_mcp_user_by_token


class McpTokenVerifier(TokenVerifier):
    async def verify_token(self, token: str) -> AccessToken | None:
        db = SessionLocal()
        try:
            user = find_mcp_user_by_token(db, token)
            if user is None:
                return None
            return AccessToken(
                token=token,
                client_id=f"mcp-user-{user.id}",
                scopes=["svg:tasks"],
                subject=str(user.id),
                claims={"name": user.name},
            )
        finally:
            db.close()
