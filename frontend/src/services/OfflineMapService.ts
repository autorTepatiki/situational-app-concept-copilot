import { OfflineManager } from '@maplibre/maplibre-react-native';
import { OFFLINE_SIZE_LIMIT_BYTES, OFFLINE_TILE_LIMIT } from '../config/region';

export type OfflineMapPack = {
  id: string;
  metadata: Record<string, unknown>;
  bounds: [number, number, number, number];
  sizeBytes: number;
  state: string;
};

function tilesForZoom(
  west: number,
  south: number,
  east: number,
  north: number,
  zoom: number,
): number {
  const n = 2 ** zoom;
  const x = (longitude: number) => Math.floor(((longitude + 180) / 360) * n);
  const y = (latitude: number) => {
    const radians = (latitude * Math.PI) / 180;
    return Math.floor(((1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2) * n);
  };
  return (Math.abs(x(east) - x(west)) + 1) * (Math.abs(y(south) - y(north)) + 1);
}

export function estimateTileCount(bounds: [number, number, number, number]): number {
  let count = 0;
  for (let zoom = 6; zoom <= 14; zoom += 1) count += tilesForZoom(...bounds, zoom);
  return count;
}

export async function downloadOfflineArea(
  bounds: [number, number, number, number],
  styleUrl: string,
  name: string,
  onProgress: (progress: number) => void,
): Promise<void> {
  const tileCount = estimateTileCount(bounds);
  if (tileCount > OFFLINE_TILE_LIMIT) {
    throw new Error(`La zona requiere ${tileCount} teselas; el máximo por descarga es ${OFFLINE_TILE_LIMIT}. Acerca el mapa.`);
  }
  OfflineManager.setTileCountLimit(OFFLINE_TILE_LIMIT);
  return new Promise<void>((resolve, reject) => {
    let packId: string | null = null;
    let settled = false;
    const fail = async (message: string) => {
      if (settled) return;
      settled = true;
      try {
        if (packId) {
          await OfflineManager.deletePack(packId);
          OfflineManager.removeListener(packId);
        }
      } catch (cleanupError) {
        reject(
          new Error(
            `${message} No se pudo limpiar la descarga parcial: ${
              cleanupError instanceof Error ? cleanupError.message : 'error desconocido'
            }`,
          ),
        );
        return;
      }
      reject(new Error(message));
    };
    void OfflineManager.createPack(
      {
        bounds,
        mapStyle: styleUrl,
        minZoom: 6,
        maxZoom: 14,
        metadata: { name, createdAt: Date.now(), plannedTiles: tileCount },
      },
      (offlinePack, status) => {
        packId = offlinePack.id;
        if (status.completedResourceSize > OFFLINE_SIZE_LIMIT_BYTES) {
          void fail('La zona supera el límite de 50 MB y se eliminó la descarga parcial.');
          return;
        }
        onProgress(status.percentage);
        if (status.state === 'complete' && !settled) {
          settled = true;
          OfflineManager.removeListener(offlinePack.id);
          resolve();
        }
      },
      (offlinePack, error) => {
        packId = offlinePack.id;
        void fail(`Error descargando teselas: ${error.message}`);
      },
    )
      .then(pack => {
        packId = pack.id;
      })
      .catch(error => {
        if (!settled) {
          settled = true;
          reject(error instanceof Error ? error : new Error('No se pudo crear la zona offline.'));
        }
      });
  });
}

export async function listOfflineAreas(): Promise<OfflineMapPack[]> {
  const packs = await OfflineManager.getPacks();
  return Promise.all(
    packs.map(async pack => {
      const status = await pack.status();
      return {
        id: pack.id,
        metadata: pack.metadata,
        bounds: pack.bounds,
        sizeBytes: status.completedResourceSize,
        state: status.state,
      };
    }),
  );
}

export async function deleteOfflineArea(id: string): Promise<void> {
  await OfflineManager.deletePack(id);
}
