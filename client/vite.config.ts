import path from 'node:path';
import { defineConfig, loadEnv, type UserConfig } from 'vite';
import react from '@vitejs/plugin-react';

const repoRoot = path.resolve(import.meta.dirname, '..');
const DEFAULT_TIMEZONE = 'Europe/Kyiv';

// Порожнє значення дає типовий пояс; некоректне зупиняє збірку зрозумілим повідомленням,
// а не сирим RangeError з Intl (#120).
export function resolveAppTimezone(value: string | undefined): string {
  const requested = (value ?? '').trim() || DEFAULT_TIMEZONE;
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: requested }).resolvedOptions().timeZone;
  } catch {
    throw new Error(
      `APP_TIMEZONE="${requested}" у .env не є часовим поясом IANA. Вкажи, наприклад, "${DEFAULT_TIMEZONE}" або залиш порожнім.`,
    );
  }
}

// envDir винесено в параметр, щоб тест збирав клієнт без .env або з .env.example у тимчасовій
// папці, не чіпаючи .env розробника (#120, RP-08). Звичайний запуск читає корінь репозиторію.
export function createClientConfig(mode: string, envDir: string = repoRoot): UserConfig {
  // Один .env у корені репозиторію для клієнта й сервера (ADR-0007).
  const env = loadEnv(mode, envDir, '');
  // Порожнє значення означає типове, як на сервері й для APP_TIMEZONE (#144): `??` пропустив би '',
  // і проксі пішов би на `http://localhost:`, а клієнт — на порт 0.
  const serverPort = env.SERVER_PORT || '3000';
  // Домен HTTPS-тунеля для перевірки на телефоні (issue #57): Vite відхиляє невідомі хости,
  // тож без нього телефон отримає «Blocked host». Порожнє значення: інших хостів не відкриваємо.
  const tunnelDomain = (env.TUNNEL_DOMAIN ?? '').trim();
  // У браузер передається лише публічний часовий пояс; решта .env лишається на сервері.
  // envPrefix не задаємо: типовий VITE_ не пропускає в import.meta.env жодної змінної проєкту.
  const appTimezone = resolveAppTimezone(env.APP_TIMEZONE);

  return {
    envDir,
    define: { __APP_TIMEZONE__: JSON.stringify(appTimezone) },
    plugins: [react()],
    server: {
      port: Number(env.CLIENT_PORT || 5173),
      strictPort: true,
      allowedHosts: tunnelDomain ? [tunnelDomain] : [],
      // Клієнт і API на одному походженні: без CORS і окремого HTTPS для API (ADR-0002, ADR-0005).
      proxy: {
        '/api': `http://localhost:${serverPort}`,
      },
    },
  };
}

export default defineConfig(({ mode }) => createClientConfig(mode));
