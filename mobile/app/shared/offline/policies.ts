/** Реестр актуальности кэша — общий движок для обоих приложений.
 *  Таблица политик у каждого приложения своя: регистрируется через
 *  `registerCachePolicies` до `bootstrapOfflineCache` (см. App.tsx). */

export interface CachePolicy {
  /** Сущность для инвалидации после мутаций (например 'repair-orders'). */
  entity: string;
  /** Префикс пути API без query; выбирается самое длинное совпадение. */
  pathPrefix: string;
  /** Через сколько мс запись считается протухшей (влияет на флаг stale при онлайне). */
  ttlMs: number;
  /** Разрешено ли показывать запись без сети. false — только свежие данные с сервера. */
  offlineReadable: boolean;
  /** Горячие сущности вытеснение щадит дольше остальных. */
  hot?: boolean;
}

export const CACHE_POLICIES: CachePolicy[] = [];

/** Регистрация политик приложения (вызывать один раз на старте). */
export function registerCachePolicies(policies: CachePolicy[]): void {
  CACHE_POLICIES.length = 0;
  CACHE_POLICIES.push(...policies);
}

export function policyForPath(path: string): CachePolicy | undefined {
  const clean = path.split("?")[0];
  let best: CachePolicy | undefined;
  for (const policy of CACHE_POLICIES) {
    if (
      clean.startsWith(policy.pathPrefix) &&
      (!best || policy.pathPrefix.length > best.pathPrefix.length)
    ) {
      best = policy;
    }
  }
  return best;
}

/** Только для тестов: подмена/добавление политик. */
export function __registerPolicyForTest(policy: CachePolicy): void {
  CACHE_POLICIES.push(policy);
}
