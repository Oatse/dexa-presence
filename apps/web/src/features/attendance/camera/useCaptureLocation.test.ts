import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCaptureLocation } from './useCaptureLocation';

type Success = (position: GeolocationPosition) => void;
let requests: { success: Success; failure: () => void }[];
let getCurrentPosition: ReturnType<typeof vi.fn>;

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
  getCurrentPosition = vi.fn((success: Success, failure: () => void) =>
    requests.push({ success, failure }),
  );
  Object.defineProperty(navigator, 'geolocation', {
    value: { getCurrentPosition },
    configurable: true,
  });
});

function mounted() {
  const view = renderHook(() => useCaptureLocation());
  act(() => view.result.current.request());
  return view;
}

describe('useCaptureLocation', () => {
  it('asks once for a fresh high-accuracy fix and reports its accuracy', () => {
    const { result } = mounted();
    expect(result.current.status).toBe('locating');
    expect(getCurrentPosition).toHaveBeenCalledWith(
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
  });

  it('treats unsupported, denied and timeout as unavailable', () => {
    const { result } = mounted();
    act(() => requests[0]!.failure());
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
    act(() => result.current.request());
    act(() => requests[1]!.success(position(-6.2, 106.8)));
    expect(result.current.status).toBe('locating');
    act(() => requests[2]!.success(position(-6.3, 106.9, { age: 31_000 })));
    expect(result.current.status).toBe('ready');
    expect(result.current.freeze()).toBeNull();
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
