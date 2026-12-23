export function normalizeHeading(degrees: number): number {
  return ((degrees % 360) + 360) % 360;
}

export function circularMean(degrees: number[]): number {
  if (!degrees.length) {
    throw new Error('No hay rumbos para promediar');
  }
  const radians = degrees.map(value => (normalizeHeading(value) * Math.PI) / 180);
  const x = radians.reduce((sum, angle) => sum + Math.cos(angle), 0);
  const y = radians.reduce((sum, angle) => sum + Math.sin(angle), 0);
  if (Math.hypot(x, y) < 1e-12) {
    throw new Error('Los rumbos se cancelan y no tienen promedio definido');
  }
  return normalizeHeading(Math.round((Math.atan2(y, x) * 180) / Math.PI));
}

export function lowPassHeading(previous: number, current: number, alpha = 0.2): number {
  if (alpha <= 0 || alpha > 1) throw new Error('El factor de suavizado debe estar en el intervalo (0, 1].');
  const previousRadians = (normalizeHeading(previous) * Math.PI) / 180;
  const currentRadians = (normalizeHeading(current) * Math.PI) / 180;
  const x = (1 - alpha) * Math.cos(previousRadians) + alpha * Math.cos(currentRadians);
  const y = (1 - alpha) * Math.sin(previousRadians) + alpha * Math.sin(currentRadians);
  return normalizeHeading((Math.atan2(y, x) * 180) / Math.PI);
}

export function downwindRotation(direction: number): number {
  return normalizeHeading(direction + 180);
}

export function compassLabel(direction: number): string {
  const names = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  return names[Math.round(normalizeHeading(direction) / 45) % 8];
}
