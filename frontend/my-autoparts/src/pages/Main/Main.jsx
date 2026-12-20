import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { Download } from 'lucide-react';
import { useShowSiteReviews } from '../../utils/siteReviewsPublic';
import { MOBILE_PULL_REFRESH_EVENT } from '../../utils/mobileRouteRefresh';
import { navigateToVinCatalog } from '../../utils/vinCatalogNavigation';
import { normalizeVinForSearchOrNull } from '../../utils/laximoVin';
import VinScanModal from '../../components/VinScanner/VinScanModal';
import VinScanTriggerButton from '../../components/VinScanner/VinScanTriggerButton';
import ReviewsSection from '../../components/Reviews/ReviewsSection';
import FeaturedLandingsSection from '../../components/Seo/FeaturedLandingsSection';
import HomeOrganizations from '../../components/Home/HomeOrganizations';
import SellerRegistrationForm from '../../components/SellerRegistration/SellerRegistrationForm';
import { buildHomeSeo, buildHomeStructuredData, PageSeoHelmet } from '../../utils/pageSeo';
import { COPY } from '../../utils/brandCopy';

const containerClass = 'mx-auto w-full max-w-sg-content px-4 max-lg:px-3 sm:px-6 lg:px-8';

const searchExamples = ['Тормозные колодки', 'Фильтр масляный', 'VIN автомобиля'];

const audiences = [
  {
    key: 'buy',
    label: 'Если вам нужна деталь',
    title: 'Найти и купить запчасть',
    text: 'Пишете, что ищете, — видите, у кого это есть, сколько стоит и когда можно забрать.',
    points: [
      'Новые детали от поставщиков и б/у с разборов',
      'Подбор по VIN, чтобы деталь точно подошла',
      'Вопросы продавцу — в чате на сайте',
    ],
    linkLabel: 'Открыть каталог',
  },
  {
    key: 'sell',
    label: 'Если вы продаёте запчасти',
    title: 'Продавать через сайт',
    text: 'Для авторазборов и магазинов: выкладываете детали, а заказы и сообщения приходят в один кабинет.',
    points: [
      'Склад и остатки без таблиц',
      'Выгрузка на Авито и Дром',
      'Заказы и чат с покупателями',
    ],
    linkLabel: 'Подключиться',
    anchor: true,
  },
  {
    key: 'service',
    label: 'Если у вас автосервис',
    title: 'Управлять автосервисом',
    text: 'Для сервисов, которые чинят автомобили: от записи клиента до расчёта зарплаты мастера.',
    points: [
      'Онлайн-запись и планировщик по постам',
      'Заказ-наряды с печатью документов',
      'Склад, финансы, зарплата и отчёты',
    ],
    linkLabel: 'Подключиться',
    anchor: true,
  },
];

const buySteps = [
  ['Ищете', 'по названию, артикулу или VIN'],
  ['Выбираете', 'по цене, состоянию и сроку'],
  ['Заказываете', 'и общаетесь с продавцом в чате'],
];

const autoserviceFeatures = [
  ['Запись клиентов', 'Онлайн-запись и подтверждение заявок от администраторов сервиса.'],
  ['Заказ-наряды', 'Работы, запчасти и подрядчики в одном документе. Печать заказ-наряда, счёта, акта и чека.'],
  ['Клиенты и их машины', 'История ремонтов по каждому автомобилю: что делали, когда и за сколько.'],
  ['Склад и закупки', 'Запчасти, остатки и перемещения между складами.'],
  ['Финансы и зарплата', 'Доходы, расходы и расчёт зарплаты мастеров.'],
  ['Отчёты', 'Выручка, загрузка постов и самые ходовые работы.'],
];

function Main() {
  const navigate = useNavigate();
  const showNewAutoparts = useSelector((state) => state.publicInfo.showNewAutoparts !== false);
  const showSiteReviews = useShowSiteReviews();
  const mobileApkUrl = useSelector((state) => state.publicInfo.mobileApkUrl || null);
  const mobileApkVersion = useSelector((state) => state.publicInfo.mobileApkVersion || null);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [vinScanOpen, setVinScanOpen] = useState(false);
  const [homeRefreshKey, setHomeRefreshKey] = useState(0);

  useEffect(() => {
    const onPullRefresh = (event) => {
      if (event.detail?.pathname === '/') {
        setHomeRefreshKey((key) => key + 1);
      }
    };
    window.addEventListener(MOBILE_PULL_REFRESH_EVENT, onPullRefresh);
    return () => window.removeEventListener(MOBILE_PULL_REFRESH_EVENT, onPullRefresh);
  }, []);

  const autopartsPath = showNewAutoparts ? '/autoparts/new' : '/autoparts/used';
  const seo = buildHomeSeo();
  const homeStructuredData = buildHomeStructuredData();

  const runSearch = (e) => {
    e?.preventDefault();
    const trimmed = query.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    const vin = normalizeVinForSearchOrNull(trimmed);
    if (vin) {
      navigateToVinCatalog(navigate, vin);
      setBusy(false);
      return;
    }
    navigate(`/find?q=${encodeURIComponent(trimmed)}`);
    setBusy(false);
  };

  const handleVinScanConfirm = (vin) => {
    setVinScanOpen(false);
    setQuery(vin);
    navigateToVinCatalog(navigate, vin);
  };

  const scrollToSellerForm = (e) => {
    e?.preventDefault();
    document.getElementById('seller-registration')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const quickLinks = [
    showNewAutoparts ? { to: '/autoparts/new', label: 'Новые запчасти' } : null,
    { to: '/autoparts/used', label: 'Б/у запчасти' },
    { to: '/catalog', label: 'Подбор по VIN' },
  ].filter(Boolean);

  return (
    <div className="w-full bg-white text-ink">
      <PageSeoHelmet seo={seo} />
      <script type="application/ld+json">{JSON.stringify(homeStructuredData)}</script>

      <section className="border-b border-line bg-[#fff8e1]">
        <div className={`${containerClass} pb-10 pt-8 sm:pb-14 sm:pt-14`}>
          <p className="text-sm text-ink-muted">Свой Гараж · Екатеринбург и вся Россия</p>
          <h1 className="mt-3 max-w-3xl text-[2rem] font-extrabold leading-[1.1] tracking-tight sm:text-5xl">
            Запчасти для машины —
            <br className="hidden sm:block" />{' '}
            <span className="bg-[#ffd43b] px-1">новые и б/у</span> в одном месте
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-ink-soft sm:text-lg">
            Напишите, какая деталь нужна, — покажем, у кого она есть, сколько стоит и когда её можно получить.
          </p>

          <form onSubmit={runSearch} className="mt-8 max-w-3xl">
            <label htmlFor="main-search" className="sr-only">Поиск запчасти</label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative min-w-0 flex-1">
                <input
                  id="main-search"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={COPY.searchPlaceholder}
                  disabled={busy}
                  className="h-14 w-full rounded-lg border-2 border-ink bg-white pl-4 pr-14 text-base text-ink placeholder:text-ink-faint focus:outline-none focus:ring-4 focus:ring-[#ffd43b]/60 disabled:opacity-60"
                />
                <VinScanTriggerButton
                  onClick={() => setVinScanOpen(true)}
                  disabled={busy}
                  className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-md text-ink-soft transition hover:bg-surface-subtle"
                />
              </div>
              <button
                type="submit"
                disabled={busy || !query.trim()}
                className="h-14 shrink-0 rounded-lg bg-ink px-8 text-base font-semibold text-white transition hover:bg-ink-soft disabled:cursor-not-allowed disabled:opacity-50"
              >
                {COPY.searchCta}
              </button>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <span className="text-ink-muted">Например:</span>
              {searchExamples.map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => setQuery(example)}
                  className="text-ink-soft underline decoration-line-strong underline-offset-4 transition hover:text-ink hover:decoration-ink"
                >
                  {example}
                </button>
              ))}
            </div>
          </form>

          <nav aria-label="Разделы каталога" className="mt-8 flex flex-wrap gap-2">
            {quickLinks.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line-strong px-4 text-sm font-semibold text-ink transition hover:border-ink"
              >
                {item.label}
                <span aria-hidden className="text-ink-faint">→</span>
              </Link>
            ))}
          </nav>
        </div>
      </section>

      <section className="border-b border-line">
        <div className={`${containerClass} py-10 sm:py-14`}>
          <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Кому и чем полезен сайт</h2>
          <div className="mt-8 grid border-t-2 border-ink md:grid-cols-3">
            {audiences.map((item, index) => (
              <article
                key={item.key}
                className={`flex flex-col border-t-4 py-6 md:px-6 md:first:pl-0 md:last:pr-0 ${
                  index === 0
                    ? 'border-[#ff5a1f]'
                    : index === 1
                      ? 'border-[#ffd43b]'
                      : 'border-[#2f6bff]'
                } ${index > 0 ? 'border-l border-line md:border-t-0' : ''}`}
              >
                <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">{item.label}</p>
                <h3 className="mt-2 text-xl font-bold">{item.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">{item.text}</p>
                <ul className="mt-4 flex-1 space-y-2 text-sm text-ink-soft">
                  {item.points.map((point) => (
                    <li key={point} className="flex gap-2.5">
                      <span aria-hidden className="mt-[0.45rem] h-1.5 w-1.5 shrink-0 bg-[#f2b705]" />
                      {point}
                    </li>
                  ))}
                </ul>
                {item.anchor ? (
                  <a
                    href="#seller-registration"
                    onClick={scrollToSellerForm}
                    className="mt-5 w-fit text-sm font-semibold text-ink underline underline-offset-4 hover:text-ink-soft"
                  >
                    {item.linkLabel} →
                  </a>
                ) : (
                  <Link
                    to={autopartsPath}
                    className="mt-5 w-fit text-sm font-semibold text-ink underline underline-offset-4 hover:text-ink-soft"
                  >
                    {item.linkLabel} →
                  </Link>
                )}
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="border-b border-line bg-[#0f2a5c] text-white">
        <div className={`${containerClass} py-10 sm:py-12`}>
          <h2 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">Как купить деталь</h2>
          <ol className="mt-6 grid gap-6 sm:grid-cols-3">
            {buySteps.map(([title, text], index) => (
              <li key={title} className="flex items-baseline gap-4">
                <span className="text-4xl font-extrabold leading-none text-[#f2b705]">{index + 1}</span>
                <span>
                  <span className="block text-lg font-bold">{title}</span>
                  <span className="block text-sm text-white/70">{text}</span>
                </span>
              </li>
            ))}
          </ol>
          <p className="mt-6 text-sm text-white/70">
            Регистрация бесплатная и нужна только для заказа — искать и смотреть цены можно без неё.
          </p>
        </div>
      </section>

      <section className="border-b border-line bg-[#e8f0ff]">
        <div className={`${containerClass} py-10 sm:py-14`}>
          <p className="text-sm font-semibold uppercase tracking-wider text-[#1f4fc4]">Автосервисы</p>
          <h2 className="mt-2 max-w-2xl text-2xl font-extrabold tracking-tight sm:text-3xl">
            Что умеет кабинет автосервиса
          </h2>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-ink-soft">
            Всё, что обычно держат в блокноте, таблицах и нескольких программах, собрано в одном кабинете.
            Сотрудники видят только свои разделы — те, к которым им дали доступ.
          </p>
          <ul className="mt-8 grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            {autoserviceFeatures.map(([title, text]) => (
              <li key={title} className="border-l-4 border-[#2f6bff] bg-white py-3 pl-4 pr-3">
                <h3 className="font-bold text-ink">{title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-ink-soft">{text}</p>
              </li>
            ))}
          </ul>
          {mobileApkUrl ? (
            <div className="mt-8">
              <a
                href={mobileApkUrl}
                className="inline-flex min-h-12 items-center gap-3 rounded-lg bg-[#1f4fc4] px-6 text-base font-semibold text-white transition hover:bg-[#2f6bff]"
              >
                <Download className="h-5 w-5" strokeWidth={2} aria-hidden />
                Скачать приложение автосервиса
              </a>
              <p className="mt-2 text-sm text-ink-muted">
                Android · APK-файл для установки без Google Play
                {mobileApkVersion ? ` · версия ${mobileApkVersion}` : ''}
              </p>
            </div>
          ) : null}
        </div>
      </section>

      <section className="border-b border-line">
        <div className={`${containerClass} py-10 sm:py-14`}>
          <p className="text-sm font-semibold uppercase tracking-wider text-[#c43f10]">На карте</p>
          <h2 className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl">
            Организации на «Свой Гараж»
          </h2>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-ink-soft">
            Автосервисы и продавцы запчастей рядом с вами. Выберите тип, найдите организацию и откройте её карточку.
          </p>
          <div className="mt-6">
            <HomeOrganizations />
          </div>
        </div>
      </section>

      <FeaturedLandingsSection key={homeRefreshKey} />

      <section className="border-t border-line">
        <div className={`${containerClass} grid gap-10 py-10 sm:py-14 lg:grid-cols-12 lg:gap-12`}>
          <div className="lg:col-span-5">
            <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Подключить разбор, магазин или автосервис</h2>
            <p className="mt-4 leading-relaxed text-ink-soft">
              Выберите, кто вы, и оставьте контакты. Мы проверим заявку и пришлём доступ в кабинет на почту.
            </p>
            <dl className="mt-6 divide-y divide-line border-y border-line text-sm">
              <div className="flex justify-between gap-4 py-3">
                <dt className="text-ink-muted">Направление</dt>
                <dd className="text-right font-semibold">продажа запчастей или автосервис</dd>
              </div>
              <div className="flex justify-between gap-4 py-3">
                <dt className="text-ink-muted">Доступ</dt>
                <dd className="text-right font-semibold">после проверки заявки</dd>
              </div>
            </dl>
          </div>
          <div className="lg:col-span-7">
            <SellerRegistrationForm id="seller-registration" />
          </div>
        </div>
      </section>

      {showSiteReviews ? (
        <div className="border-t border-line [&_section]:border-0 [&_section]:bg-transparent">
          <ReviewsSection />
        </div>
      ) : null}

      <VinScanModal
        open={vinScanOpen}
        onClose={() => setVinScanOpen(false)}
        onConfirm={handleVinScanConfirm}
      />
    </div>
  );
}

export default Main;
