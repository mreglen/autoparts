# -*- coding: utf-8 -*-
from fpdf import FPDF

OUT = r"C:\Users\khram\OneDrive\Рабочий стол\Резюме — Илья Храмцов.pdf"

FONT_DIR = r"C:\Windows\Fonts"

class Resume(FPDF):
    def header(self):
        self.set_fill_color(30, 41, 59)  # slate-800
        self.rect(0, 0, self.w, 34, "F")
        self.set_y(9)
        self.set_font("arialb", "", 20)
        self.set_text_color(255, 255, 255)
        self.cell(0, 8, "Илья Храмцов", align="C", new_x="LMARGIN", new_y="NEXT")
        self.set_font("arial", "", 12)
        self.set_text_color(203, 213, 225)
        self.cell(0, 6, "Разработчик — fullstack, mobile, DevOps", align="C", new_x="LMARGIN", new_y="NEXT")
        self.ln(4)
        self.set_text_color(30, 41, 59)

    def footer(self):
        self.set_y(-14)
        self.set_font("arial", "", 8)
        self.set_text_color(148, 163, 184)
        self.cell(0, 8, f"Страница {self.page_no()}/{{nb}}", align="C")

    def section(self, title):
        self.ln(3)
        self.set_font("arialb", "", 12)
        self.set_text_color(30, 41, 59)
        self.set_fill_color(226, 232, 240)
        self.cell(0, 8, "  " + title.upper(), fill=True, new_x="LMARGIN", new_y="NEXT")
        self.ln(1.5)

    def body(self, text, size=10.5):
        self.set_font("arial", "", size)
        self.set_text_color(51, 65, 85)
        self.multi_cell(0, 5.2, text)
        self.ln(1)

    def bullet(self, text):
        self.set_font("arial", "", 10.5)
        self.set_text_color(51, 65, 85)
        x = self.get_x()
        self.cell(5, 5.2, "•")
        w = self.w - self.r_margin - self.get_x()
        self.multi_cell(w, 5.2, "  " + text, new_x="LMARGIN")

pdf = Resume()
pdf.add_font("arial", "", FONT_DIR + r"\arial.ttf")
pdf.add_font("arialb", "", FONT_DIR + r"\arialbd.ttf")
pdf.set_auto_page_break(auto=True, margin=18)
pdf.set_margins(16, 42, 16)
pdf.add_page()
pdf.alias_nb_pages()

# ---- О себе ----
pdf.section("О себе")
pdf.body(
    "Разработчик полного цикла: проектирую и поддерживаю production-платформу "
    "— веб-приложение, REST API, мобильное приложение, фоновые задачи и инфраструктуру. "
    "Самостоятельно довожу задачи от проектирования базы данных до деплоя и мониторинга. "
    "Аккуратно работаю с легаси, пишу читаемый код и автоматизирую рутину."
)

# ---- Технологии ----
pdf.section("Технологии")
pdf.body("Frontend: React 19, Redux Toolkit, React Router 7, Vite, Tailwind CSS, TypeScript")
pdf.body("Mobile: React Native 0.88, Expo (SDK 58), React Navigation, TanStack Query, SQLite (offline), SecureStore, EAS Build")
pdf.body("Backend: Python 3.11+, FastAPI, SQLAlchemy 2.0, Alembic, Pydantic v2, Celery, Redis, PostgreSQL")
pdf.body("Прочее: python-telegram-bot, Node.js, PyInstaller, OpenAPI-кодогенерация, Sentry, Playwright")
pdf.body("DevOps: Linux, nginx, systemd, pgbouncer, Docker, shell/bash-скрипты деплоя, systemd-автоматизация, резервное копирование БД")

# ---- Опыт ----
pdf.section("Опыт")
pdf.set_font("arialb", "", 10.5)
pdf.set_text_color(30, 41, 59)
pdf.cell(0, 6, "Production-платформа для автосервисов и e-commerce", new_x="LMARGIN", new_y="NEXT")
pdf.set_font("arial", "", 9.5)
pdf.set_text_color(100, 116, 139)
pdf.cell(0, 5, "2025 — настоящее время · production-проект · fullstack-разработка и поддержка", new_x="LMARGIN", new_y="NEXT")
pdf.ln(1)

bullets = [
    "Спроектировал и реализовал многопользовательскую платформу: React SPA + REST API на FastAPI + PostgreSQL, с ролевой моделью и изоляцией данных между организациями.",
    "Реализовал складской учёт, заказ-наряды, визуальный планировщик записей, CRM-функции и интеграцию с внешними API поставщиков (поиск, корзина, окна доставки).",
    "Настроил фоновые задачи на Celery + Redis: генерация отчётов и документов, синхронизации, health-monitoring инфраструктуры.",
    "Разработал мобильное приложение на React Native/Expo с offline-режимом (локальная SQLite, очередь операций, SecureStore) и автоматической публикацией APK через EAS Build из админ-панели.",
    "Написал десктопного агента на Python для печати документов на рабочих местах автосервисов, включая установщик под Windows.",
    "Реализовал Telegram-ботов: мониторинг ошибок инфраструктуры и бот управления VPN-сервисом (VLESS Reality / Marzban, Docker, systemd).",
    "Построил production-инфраструктуру: nginx + gunicorn + pgbouncer, systemd-юниты, скрипт атомарного деплоя с health-checks и rollback, бэкапы PostgreSQL.",
    "Настроил мониторинг ошибок (Sentry), сквозную типизацию API (OpenAPI → TypeScript-типы клиента) и юнит-тесты backend.",
]
for b in bullets:
    pdf.bullet(b)

pdf.output(OUT)
print("saved:", OUT)
