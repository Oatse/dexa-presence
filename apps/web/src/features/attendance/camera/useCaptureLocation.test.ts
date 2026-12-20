import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCaptureLocation } from './useCaptureLocation';

type Success = (position: GeolocationPosition) => void;
let requests: { success: Success; failure: PositionErrorCallback }[];
let watchPosition: ReturnType<typeof vi.fn>;
let clearWatch: ReturnType<typeof vi.fn>;

function position(
  latitude: number,
  longitude: number,
  {
    accuracy = 12,
    altitude = 55,
    age = 0,
  }: { accuracy?: number; altitude?: number | null; age?: number } = {},
) {
  return {
    coords: { latitude, longitude, accuracy, altitude },
    timestamp: Date.now() - age,
  } as GeolocationPosition;
}

beforeEach(() => {
  requests = [];
  watchPosition = vi.fn((success: Success, failure: PositionErrorCallback) =>
    requests.push({ success, failure }),
  );
  clearWatch = vi.fn();
  Object.defineProperty(navigator, 'geolocation', {
    value: { watchPosition, clearWatch },
    configurable: true,
  });
});

function mounted() {
  const view = renderHook(() => useCaptureLocation());
  act(() => view.result.current.request());
  return view;
}

describe('useCaptureLocation', () => {
  it('watches for a fresh high-accuracy fix and reports its accuracy', () => {
    const { result } = mounted();
    expect(result.current.status).toBe('locating');
    expect(watchPosition).toHaveBeenCalledWith(
      expect.any(Function),
      expect.any(Function),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 5000 },
    );
    act(() => requests[0]!.success(position(0, 0, { altitude: null })));
    expect(result.current).toMatchObject({ status: 'ready', accuracyM: 12 });
    expect(result.current.freeze()).toMatchObject({
      latitude: 0,
      longitude: 0,
      accuracyM: 12,
      altitudeM: null,
    });
    expect(clearWatch).toHaveBeenCalledWith(1);
  });

  it('treats unsupported, denied and timeout as unavailable', () => {
    const { result } = mounted();
    act(() => requests[0]!.failure({ code: 2 } as GeolocationPositionError));
    expect(result.current.status).toBe('unavailable');
    expect(result.current.freeze()).toBeNull();

    Object.defineProperty(navigator, 'geolocation', {
      value: undefined,
      configurable: true,
    });
    const unsupported = mounted();
    expect(unsupported.result.current.status).toBe('unavailable');
  });

  it('ignores callbacks after freeze or a newer request, and drops a fix older than 30 s', () => {
    const { result } = mounted();
    expect(result.current.freeze()).toBeNull();
    act(() => requests[0]!.success(position(-6.2, 106.8)));
    expect(result.current.status).toBe('locating');
    expect(result.current.freeze()).toBeNull();

    act(() => result.current.request());
    expect(clearWatch).toHaveBeenCalledWith(1);
    act(() => result.current.request());
    expect(clearWatch).toHaveBeenCalledWith(2);
    act(() => requests[1]!.success(position(-6.2, 106.8)));
    expect(result.current.status).toBe('locating');
    act(() => requests[2]!.success(position(-6.3, 106.9, { age: 31_000 })));
    expect(result.current.status).toBe('ready');
    expect(result.current.freeze()).toBeNull();
  });

  it('freezes a refreshed fix even when the camera has been open over 30 seconds', () => {
    const now = Date.now();
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(now);
    const { result } = mounted();
    act(() => requests[0]!.success(position(-6.2, 106.8)));
    nowSpy.mockReturnValue(now + 40_000);
    act(() => requests[0]!.success(position(-6.3, 106.9)));
    expect(result.current.freeze()).toMatchObject({
      latitude: -6.3,
      longitude: 106.9,
    });
    nowSpy.mockRestore();
  });

  it('keeps a received fix available when the watch later reports an error', () => {
    const { result } = mounted();
    act(() => requests[0]!.success(position(-6.2, 106.8)));
    act(() => requests[0]!.failure({ code: 2 } as GeolocationPositionError));
    expect(result.current.status).toBe('ready');
  });

  it('distinguishes permission denial and clears it on retry', () => {
    const { result } = mounted();
    act(() => requests[0]!.failure({ code: 1 } as GeolocationPositionError));
    expect(result.current).toMatchObject({
      status: 'unavailable',
      permissionDenied: true,
    });
    act(() => result.current.request());
    expect(result.current).toMatchObject({
      status: 'locating',
      permissionDenied: false,
    });
  });

  it('clears an active watch on unmount', () => {
    const { unmount } = mounted();
    unmount();
    expect(clearWatch).toHaveBeenCalledWith(1);
  });

  it('drops an altitude outside the accepted range and a fix too coarse to send', () => {
    const { result } = mounted();
    act(() => requests[0]!.success(position(1, 2, { altitude: 200_000 })));
    expect(result.current.freeze()?.altitudeM).toBeNull();
    act(() => result.current.request());
    act(() => requests[1]!.success(position(1, 2, { accuracy: 2_000_000 })));
    expect(result.current.status).toBe('unavailable');
  });
});
