import { NativeEventEmitter, NativeModules, Platform } from 'react-native';

type NativeOrientation = {
  trueHeading: number;
  magneticHeading: number;
  declination: number;
  tiltDegrees: number;
  accuracy: number;
};

type OrientationModule = {
  hasRequiredSensors(): Promise<boolean>;
  start(latitude: number, longitude: number, altitude: number): Promise<void>;
  stop(): Promise<void>;
  current(latitude: number, longitude: number, altitude: number): Promise<NativeOrientation>;
};

function isNativeOrientation(value: Object): value is NativeOrientation {
  return (
    'trueHeading' in value &&
    'magneticHeading' in value &&
    'declination' in value &&
    'tiltDegrees' in value &&
    'accuracy' in value
  );
}

const native = NativeModules.OrientationSensor as OrientationModule | undefined;
const emitter = native ? new NativeEventEmitter(NativeModules.OrientationSensor) : null;

export type SensorReading = NativeOrientation & { receivedAt: number };

export const SensorService = {
  async isAvailable(): Promise<boolean> {
    return Platform.OS === 'android' && Boolean(native && (await native.hasRequiredSensors()));
  },
  async start(
    onReading: (reading: SensorReading) => void,
    latitude = 0,
    longitude = 0,
    altitude = 0,
  ): Promise<() => void> {
    if (!native || !emitter) throw new Error('Los sensores no están disponibles en este dispositivo');
    const subscription = emitter.addListener('FireAwareOrientation', reading => {
      if (isNativeOrientation(reading)) onReading({ ...reading, receivedAt: Date.now() });
    });
    try {
      await native.start(latitude, longitude, altitude);
    } catch (error) {
      subscription.remove();
      throw error;
    }
    return () => {
      subscription.remove();
      void native.stop();
    };
  },
  async current(latitude: number, longitude: number, altitude = 0): Promise<NativeOrientation> {
    if (!native) throw new Error('Los sensores no están disponibles en este dispositivo');
    if (!emitter) throw new Error('Los sensores no están disponibles en este dispositivo');
    return new Promise((resolve, reject) => {
      let timeout: ReturnType<typeof setTimeout>;
      const subscription = emitter.addListener('FireAwareOrientation', value => {
        if (!isNativeOrientation(value)) return;
        clearTimeout(timeout);
        subscription.remove();
        void native.stop();
        resolve(value);
      });
      timeout = setTimeout(() => {
        subscription.remove();
        void native.stop();
        reject(new Error('No se recibieron datos de orientación. Recalibra los sensores e intenta nuevamente.'));
      }, 4000);
      void native.start(latitude, longitude, altitude).catch(error => {
        clearTimeout(timeout);
        subscription.remove();
        reject(error);
      });
    });
  },
};
