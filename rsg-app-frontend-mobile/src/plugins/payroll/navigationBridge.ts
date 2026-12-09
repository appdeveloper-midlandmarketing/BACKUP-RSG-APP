type NavigateFn = (screenName: string, params?: Record<string, any>) => void;

let registeredNavigate: NavigateFn | null = null;
const pendingListeners = new Set<() => void>();

export function registerPayrollNavigator(fn: NavigateFn): void {
  registeredNavigate = fn;
}

export function navigateToPayrollScreen(
  screenName: string,
  params?: Record<string, any>
): boolean {
  if (!registeredNavigate) return false;
  try {
    registeredNavigate(screenName, params);
    return true;
  } catch {
    return false;
  }
}

export function emitPayrollDataChanged(): void {
  pendingListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore listener errors
    }
  });
}

export function subscribePayrollDataChanged(cb: () => void): () => void {
  pendingListeners.add(cb);
  return () => {
    pendingListeners.delete(cb);
  };
}
