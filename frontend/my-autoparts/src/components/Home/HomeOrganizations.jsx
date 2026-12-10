import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { MapContainer, Marker, TileLayer, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { apiAxiosUnauth } from '../../utils/apiClient';

const TYPES = [
  { id: 'all', label: 'Все' },
  { id: 'seller', label: 'Продавцы запчастей' },
  { id: 'autoservice', label: 'Автосервисы' },
];

const TYPE_STYLE = {
  seller: { bg: '#ff5a1f', text: '#ffffff', label: 'Запчасти' },
  autoservice: { bg: '#2f6bff', text: '#ffffff', label: 'СТО' },
};

const RUSSIA_CENTER = [61.5, 90.2];

const TYPE_BADGE_CLASS = {
  seller: 'bg-[#ffe1d6] text-[#c43f10]',
  autoservice: 'bg-[#dbe7ff] text-[#1f4fc4]',
};

function isValidCoord(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

function typeOf(org) {
  if (org.types?.includes('autoservice')) return 'autoservice';
  if (org.types?.includes('seller')) return 'seller';
  return null;
}

function makeIcon(type, selected) {
  const style = TYPE_STYLE[type] || { bg: '#1b1b1b', text: '#ffffff', label: 'Орг' };
  const size = selected ? 44 : 36;
  const ring = selected ? `box-shadow:0 0 0 3px #ffffff,0 0 0 5px ${style.bg};` : 'box-shadow:0 1px 4px rgba(0,0,0,.35);';
  return L.divIcon({
    className: 'home-org-marker',
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${style.bg};color:${style.text};display:flex;align-items:center;justify-content:center;font:700 12px/1 Arial,sans-serif;letter-spacing:.02em;${ring}">${style.label}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function FitBounds({ points, focus }) {
  const map = useMap();
  useEffect(() => {
    if (focus) {
      map.setView(focus, Math.max(map.getZoom(), 12), { animate: true });
      return;
    }
    if (!points.length) return;
    if (points.length === 1) {
      map.setView(points[0], 11);
      return;
    }
    map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 9 });
  }, [map, points, focus]);
  return null;
}

function InvalidateOnMount() {
  const map = useMap();
  useEffect(() => {
    const timer = window.setTimeout(() => map.invalidateSize(), 150);
    return () => window.clearTimeout(timer);
  }, [map]);
  return null;
}

/** Колесо мыши приближает/отдаляет к точке под курсором, а не к центру карты. */
function WheelZoomToCursor() {
  const map = useMap();
  useEffect(() => {
    const container = map.getContainer();
    let acc = 0;
    let timer = null;
    const onWheel = (e) => {
      if (e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      acc += e.deltaY;
      if (timer) return;
      timer = window.setTimeout(() => {
        timer = null;
        const delta = acc;
        acc = 0;
        if (Math.abs(delta) < 40) return;
        const step = delta < 0 ? 1 : -1;
        const point = map.mouseEventToContainerPoint(e);
        const latlng = map.containerPointToLatLng(point);
        map.setZoomAround(latlng, map.getZoom() + step);
      }, 60);
    };
    container.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      if (timer) window.clearTimeout(timer);
      container.removeEventListener('wheel', onWheel);
    };
  }, [map]);
  return null;
}

function Skeleton() {
  return (
    <div className="grid gap-4 md:grid-cols-[1.4fr_1fr]">
      <div className="h-[420px] animate-pulse rounded-lg bg-surface-subtle md:h-[560px]" />
      <div className="flex flex-col gap-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-24 animate-pulse rounded-lg border border-line bg-white" />
        ))}
      </div>
    </div>
  );
}

export default function HomeOrganizations() {
  const [orgs, setOrgs] = useState(null);
  const [kind, setKind] = useState('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const listRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    apiAxiosUnauth
      .get('/public/organizations')
      .then((res) => {
        if (!cancelled) setOrgs(Array.isArray(res.data) ? res.data : []);
      })
      .catch(() => {
        if (!cancelled) setOrgs([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const visibleOrgs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (orgs || []).filter((org) => {
      const type = typeOf(org) || 'all';
      if (kind !== 'all' && type !== kind) return false;
      if (!q) return true;
      return [org.name, org.city, org.address, org.phone].filter(Boolean).join(' ').toLowerCase().includes(q);
    });
  }, [orgs, kind, query]);

  const mappableOrgs = useMemo(
    () =>
      visibleOrgs.filter((org) => {
        const type = typeOf(org);
        return type && isValidCoord(org.latitude, org.longitude);
      }),
    [visibleOrgs],
  );

  const focus = useMemo(() => {
    const org = mappableOrgs.find((item) => item.id === selectedId);
    return org ? [org.latitude, org.longitude] : null;
  }, [mappableOrgs, selectedId]);

  const center = useMemo(() => {
    const lats = mappableOrgs.map((org) => org.latitude);
    const lons = mappableOrgs.map((org) => org.longitude);
    if (!lats.length) return RUSSIA_CENTER;
    return [(Math.min(...lats) + Math.max(...lats)) / 2, (Math.min(...lons) + Math.max(...lons)) / 2];
  }, [mappableOrgs]);

  useEffect(() => {
    if (selectedId && !visibleOrgs.some((org) => org.id === selectedId)) {
      setSelectedId(null);
    }
  }, [visibleOrgs, selectedId]);

  useEffect(() => {
    if (!selectedId || !listRef.current) return;
    const node = listRef.current.querySelector(`[data-org-id="${CSS.escape(String(selectedId))}"]`);
    node?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedId]);

  if (orgs === null) return <Skeleton />;
  if (orgs.length === 0) return null;
  if (kind !== 'all' && !orgs.some((org) => typeOf(org) === kind)) return null;

  const countBy = (id) => orgs.filter((org) => typeOf(org) === id).length;

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div role="tablist" aria-label="Тип организаций" className="inline-flex w-fit rounded-lg border border-line-strong bg-white p-1">
          {TYPES.map((t) => {
            const count = t.id === 'all' ? orgs.length : countBy(t.id);
            const active = kind === t.id;
            return (
              <button
                key={t.id}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => setKind(t.id)}
                className={`min-h-10 rounded-md px-4 text-sm font-semibold transition ${
                  active ? 'bg-ink text-white' : 'text-ink-soft hover:bg-surface-subtle'
                }`}
              >
                {t.label}
                <span className={`ml-2 text-xs ${active ? 'text-white/70' : 'text-ink-faint'}`}>{count}</span>
              </button>
            );
          })}
        </div>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Найти по названию или адресу"
          className="h-11 w-full rounded-lg border border-line-strong bg-white px-4 text-sm text-ink placeholder:text-ink-faint focus:border-ink focus:outline-none sm:max-w-xs"
        />
      </div>

      <div className="mt-6 grid gap-4 md:grid-cols-[1.4fr_1fr]">
        <div className="relative isolate min-h-[380px] overflow-hidden rounded-lg border border-line md:h-[560px] md:min-h-0">
          <MapContainer
            center={center}
            zoom={mappableOrgs.length === 1 ? 11 : 4}
            scrollWheelZoom={false}
            attributionControl
            className="h-full w-full [&_.leaflet-control-attribution]:hidden"
          >
            <TileLayer
              url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            />
            {mappableOrgs.map((org) => (
              <Marker
                key={org.id}
                position={[org.latitude, org.longitude]}
                icon={makeIcon(typeOf(org), selectedId === org.id)}
                eventHandlers={{ click: () => setSelectedId(org.id) }}
              />
            ))}
            <FitBounds points={mappableOrgs.map((org) => [org.latitude, org.longitude])} focus={focus} />
            <InvalidateOnMount />
            <WheelZoomToCursor />
          </MapContainer>
          {mappableOrgs.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#2b2d31]/60 px-6 text-center text-sm text-white">
              У выбранных организаций пока нет отметок на карте — смотрите список справа.
            </div>
          )}
        </div>

        <ul
          ref={listRef}
          className="flex max-h-[560px] flex-col divide-y divide-line overflow-y-auto rounded-lg border border-line bg-white md:max-h-none"
        >
          {visibleOrgs.map((org) => {
            const type = typeOf(org);
            const selected = selectedId === org.id;
            return (
              <li
                key={org.id}
                data-org-id={org.id}
                className={`p-4 transition ${selected ? 'bg-surface-muted' : 'hover:bg-surface-subtle'}`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(selected ? null : org.id);
                  }}
                  className="block w-full text-left"
                >
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="font-bold leading-snug text-ink">{org.name}</h3>
                    {type && (
                      <span className={`shrink-0 rounded px-2 py-0.5 text-xs font-semibold ${TYPE_BADGE_CLASS[type]}`}>
                        {TYPE_STYLE[type].label}
                      </span>
                    )}
                  </div>
                  {(org.address || org.city) && (
                    <p className="mt-1 text-sm text-ink-soft">{org.address || org.city}</p>
                  )}
                  {org.phone && <p className="mt-1 text-sm text-ink-muted">{org.phone}</p>}
                </button>
                <div className="mt-3 flex gap-4 text-sm">
                  <Link to={`/organizations/${org.id}`} className="font-semibold text-ink underline underline-offset-4">
                    Карточка организации
                  </Link>
                  {org.has_catalog_items && (
                    <Link
                      to={`/organizations/${org.id}`}
                      className="font-semibold text-[#c43f10] underline underline-offset-4"
                    >
                      Запчасти →
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
          {visibleOrgs.length === 0 && (
            <li className="p-8 text-center text-sm text-ink-muted">Ничего не найдено. Попробуйте другой фильтр или запрос.</li>
          )}
        </ul>
      </div>

      <p className="mt-3 text-xs text-ink-muted">
        Адреса — по точкам самовывоза организаций. Для записи в автосервис перейдите в карточку организации.
      </p>
    </div>
  );
}
