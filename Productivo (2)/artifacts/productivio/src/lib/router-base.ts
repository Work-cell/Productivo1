export function getRouterBasePath(baseUrl: string): string {
  return baseUrl.startsWith('./') ? '' : baseUrl.replace(/\/$/, '');
}
