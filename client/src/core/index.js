// Public surface of core for client modules: import { ... } from '../core/index.js'
export { api, ApiError } from './api.js';
export { useAuth } from './auth/AuthContext.jsx';
export { useApi } from './hooks.js';
export { Loading, EmptyState, ErrorState, Pagination } from './components/states.jsx';
export { default as AuthedImage } from './components/AuthedImage.jsx';
export { default as Icon, ICON_NAMES } from './components/Icon.jsx';
export { formatMoney, formatDate, formatDateTime, useConfig } from './format.js';
export { default as Dialog } from './components/Dialog.jsx';
