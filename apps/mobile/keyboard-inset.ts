import {useSyncExternalStore} from 'react';
import {DeviceEventEmitter, Dimensions, Keyboard, NativeModules, Platform} from 'react-native';

/**
 * Bottom inset, in dp, that the soft keyboard currently occupies.
 *
 * Android runs edge-to-edge, so the window is not resized for the keyboard and the native
 * IME inset is reported through BobKeyboard. iOS reports keyboard geometry directly.
 *
 * All mounted hooks share one native listener and one BobKeyboard.enable() call while active.
 */
let currentInset = 0;
let eventReceived = false;
let generation = 0;
let attachedPlatform: string | undefined;
const listeners = new Set<() => void>();
let detach: (() => void) | undefined;

function publish(next: number) {
  if (next === currentInset) return;
  currentInset = next;
  listeners.forEach(listener => listener());
}

function attach() {
  const token = ++generation;
  eventReceived = false;
  if (Platform.OS === 'android') {
    const subscription = DeviceEventEmitter.addListener(
      'BobKeyboardInset',
      (event: {imeBottom?: number}) => {
        if (generation !== token) return;
        eventReceived = true;
        const value = event?.imeBottom;
        if (typeof value === 'number' && Number.isFinite(value)) {
          publish(Math.max(0, value));
        }
      },
    );
    const native = NativeModules.BobKeyboard;
    if (native?.enable) {
      void native
        .enable()
        .then((value: unknown) => {
          if (generation === token && !eventReceived && typeof value === 'number' && Number.isFinite(value)) {
            publish(Math.max(0, value));
          }
        })
        .catch(() => {
          /* Keep the last known inset; failure is not a keyboard hide. */
        });
    }
    return () => {
      generation++;
      subscription.remove();
    };
  }
  const show = Keyboard.addListener('keyboardWillShow', event => {
    if (generation !== token) return;
    const windowHeight = Dimensions.get('window').height;
    publish(Math.max(0, windowHeight - event.endCoordinates.screenY));
  });
  const hide = Keyboard.addListener('keyboardDidHide', () => {
    if (generation !== token) return;
    publish(0);
  });
  return () => {
    generation++;
    show.remove();
    hide.remove();
  };
}

function subscribe(listener: () => void) {
  if (listeners.size === 0 || attachedPlatform !== Platform.OS) {
    detach?.();
    currentInset = 0;
    attachedPlatform = Platform.OS;
    detach = attach();
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      detach?.();
      detach = undefined;
      attachedPlatform = undefined;
      currentInset = 0;
    }
  };
}

function getSnapshot() {
  return currentInset;
}

export function useKeyboardInset(): number {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
