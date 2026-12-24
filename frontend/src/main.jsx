import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/base.css';
import './index.css';
import './styles/motion.css';
import './styles/kindexaBrandTheme.css';
import './styles/primitives.css';
import './styles/forms.css';
import './styles/contrast.css';
import './styles/toast.css';
import './styles/layoutFixes.css';
import './styles/scrollbars.css';
import './styles/parentWorkspace.css';
import './styles/buttonEdgeAlignment.css';
import './styles/tableResponsive1440.css';
import './styles/mobileResponsive375.css';
import './styles/productionGlobalUiPolish.css';
import App from './App.jsx';
import AppErrorBoundary from './components/ErrorBoundary.jsx';
import { installGlobalActionProgressGuard } from './utils/actionProgressGuard.js';

installGlobalActionProgressGuard();

// Tự động tải lại trang an toàn (tối đa 1 lần / 15 giây) nếu bản build mới vừa triển khai làm đổi hash chunk JS
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    const lastReload = Number(sessionStorage.getItem('hn_chunk_reload_at') || 0);
    if (Date.now() - lastReload > 15000) {
      event.preventDefault();
      sessionStorage.setItem('hn_chunk_reload_at', String(Date.now()));
      window.location.reload();
    }
  });

  // Ghi nhận an toàn các Promise bị từ chối ngầm (bỏ qua AbortController CanceledError hợp lệ)
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event?.reason;
    if (reason?.code === 'ERR_CANCELED' || reason?.name === 'CanceledError' || reason?.name === 'AbortError') {
      event.preventDefault();
      return;
    }
    console.warn('[UnhandledRejection]', reason?.message || reason);
  });

  // Đăng ký Service Worker PWA trên bản Production để phụ huynh & giáo viên cài Kindexa lên màn hình chính
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
  }
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>
);
