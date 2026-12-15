"""Построение и отправка писем со счётом на оплату клиентам автосервиса."""
from __future__ import annotations

import html
import secrets
from dataclasses import dataclass

from app.utils.email import send_invoice_email

INVOICE_EMAIL_DOMAIN = "svoygarage.ru"


def generate_reference_token() -> str:
    return f"sg-inv-{secrets.token_hex(4)}"


def generate_message_id(reference_token: str) -> str:
    return f"<{reference_token}@{INVOICE_EMAIL_DOMAIN}>"


@dataclass
class InvoiceEmailContent:
    plain_body: str
    html_body: str


def build_invoice_email_content(
    *,
    user_text: str,
    invoice_number: str,
    invoice_date: str,
    invoice_total: str,
    seller_name: str,
    reference_token: str,
) -> InvoiceEmailContent:
    """Собрать plain/html тела письма со счётом.

    reference_token вшивается в футер: при ответе клиента он попадает
    в цитату и служит запасным механизмом сопоставления ответа организации.
    """
    text = (user_text or "").strip()

    summary_lines = []
    if invoice_number:
        summary_lines.append(f"Номер счёта: {invoice_number}")
    if invoice_date:
        summary_lines.append(f"Дата: {invoice_date}")
    if invoice_total:
        summary_lines.append(f"Сумма к оплате: {invoice_total}")
    if seller_name:
        summary_lines.append(f"Поставщик: {seller_name}")
    summary_plain = "\n".join(summary_lines)

    plain_body = f"""{text}

{summary_plain}

Счёт приложен к письму в формате PDF.
Ответьте на это письмо — ваш ответ попадёт напрямую в автосервис.

С уважением,
{seller_name or 'автосервис'}
https://svoygarage.ru/

ref: {reference_token}
"""

    def esc(value: str) -> str:
        return html.escape(value or "")

    user_html = "<br>".join(esc(line) for line in text.splitlines()) or esc(text)

    summary_rows = ""
    for label, value in (
        ("Номер счёта", invoice_number),
        ("Дата", invoice_date),
        ("Сумма к оплате", invoice_total),
        ("Поставщик", seller_name),
    ):
        if not value:
            continue
        summary_rows += (
            f'<tr><td style="padding:4px 12px 4px 0;color:#6b7280;font-size:13px;">{esc(label)}</td>'
            f'<td style="padding:4px 0;font-size:14px;font-weight:600;">{esc(value)}</td></tr>'
        )

    html_body = f"""<!DOCTYPE html>
<html lang="ru">
<head><meta charset="utf-8"><title>{esc(invoice_number or 'Счёт на оплату')}</title></head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif;color:#1f2937;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f3f4f6;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;">
          <tr>
            <td style="padding:24px 32px 16px;border-bottom:2px solid #4f46e5;">
              <div style="font-size:18px;font-weight:600;color:#4f46e5;">{esc(seller_name or 'Свой Гараж')}</div>
              <div style="margin-top:4px;font-size:13px;color:#6b7280;">Счёт на оплату</div>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 32px;line-height:1.65;font-size:15px;">
              <p style="margin:0 0 18px;">{user_html}</p>
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 18px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:14px 18px;" width="100%">
                {summary_rows}
              </table>
              <p style="margin:0 0 6px;font-size:14px;">Счёт приложен к письму в формате PDF.</p>
              <p style="margin:0;font-size:14px;color:#374151;">Ответьте на это письмо — ваш ответ попадёт напрямую в автосервис.</p>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 32px 22px;border-top:1px solid #e5e7eb;font-size:12px;color:#9ca3af;line-height:1.5;">
              С уважением, {esc(seller_name or 'автосервис')}<br>
              <a href="https://svoygarage.ru/" style="color:#4f46e5;">svoygarage.ru</a><br>
              <span style="color:#d1d5db;">ref: {esc(reference_token)}</span>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""

    return InvoiceEmailContent(plain_body=plain_body, html_body=html_body)


def deliver_invoice_email(
    *,
    recipient: str,
    subject: str,
    user_text: str,
    invoice_number: str,
    invoice_date: str,
    invoice_total: str,
    seller_name: str,
    pdf_bytes: bytes,
    pdf_filename: str,
    reference_token: str,
) -> bool:
    content = build_invoice_email_content(
        user_text=user_text,
        invoice_number=invoice_number,
        invoice_date=invoice_date,
        invoice_total=invoice_total,
        seller_name=seller_name,
        reference_token=reference_token,
    )
    return send_invoice_email(
        recipient,
        subject,
        content.plain_body,
        content.html_body,
        pdf_bytes,
        pdf_filename,
        generate_message_id(reference_token),
    )
