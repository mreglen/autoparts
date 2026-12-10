import { lazy } from 'react';

const MAX_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [800, 2000, 5000];

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * React.lazy с автоматическими повторными попытками загрузки чанка.
 * Без этого одна неудачная сетевая загрузка оставляет Suspense
 * в состоянии загрузки навсегда (вечный скелетон / белый экран).
 */
export function lazyWithRetry(factory) {
  let promise = null;

  const load = () => {
    if (!promise) {
      promise = (async () => {
        let lastError = null;
        for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
          try {
            const module = await factory();
            return { default: module.default };
          } catch (error) {
            lastError = error;
            if (attempt < MAX_ATTEMPTS - 1) {
              await delay(RETRY_DELAYS_MS[attempt]);
            }
          }
        }
        throw lastError;
      })();
    }
    return promise;
  };

  return lazy(() => load());
}
