import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LivePractice } from '../components/LivePractice';

// Minimal camera, socket and recorder; `recorded` is what the recorder delivers.
let recorded;
let socket;

beforeEach(() => {
  const stream = { getTracks: () => [{ stop: vi.fn() }] };
  vi.stubGlobal('navigator', { ...navigator, mediaDevices: { getUserMedia: async () => stream } });
  vi.stubGlobal('AudioContext', class {
    createMediaStreamSource() { return { connect() {} }; }
    createScriptProcessor() { return { connect() {} }; }
    close() { return Promise.resolve(); }
  });
  vi.stubGlobal('WebSocket', class {
    constructor() { this.readyState = 1; socket = this; }
    send(raw) {
      if (JSON.parse(raw).type === 'stop') this.onmessage({ data: JSON.stringify({ type: 'final', smartspeak_index: 70 }) });
    }
    close() {}
  });
  vi.stubGlobal('MediaRecorder', class {
    static isTypeSupported() { return true; }
    constructor() { this.state = 'inactive'; this.mimeType = 'video/webm'; }
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; this.ondataavailable({ data: new Blob([recorded]) }); this.onstop(); }
  });
});

async function takeAndStop(onRecordingReady) {
  render(<LivePractice onRecordingReady={onRecordingReady} />);
  await userEvent.click(screen.getByRole('button', { name: /Start live practice/ }));
  await act(async () => { await socket.onmessage({ data: JSON.stringify({ type: 'ready' }) }); });
  await userEvent.click(screen.getByRole('button', { name: /Stop and get the full report/ }));
}

describe('Live take recording', () => {
  it('does not upload an empty recording and explains what happened', async () => {
    recorded = '';
    const ready = vi.fn();
    await takeAndStop(ready);
    expect(await screen.findByRole('alert')).toHaveTextContent(/recording came out empty/);
    expect(ready).not.toHaveBeenCalled();
  });

  it('hands over a recording that has content, with the live estimate', async () => {
    recorded = 'video-bytes';
    const ready = vi.fn();
    await takeAndStop(ready);
    expect(ready).toHaveBeenCalledTimes(1);
    expect(ready.mock.calls[0][0].size).toBeGreaterThan(0);
    expect(ready.mock.calls[0][1].smartspeak_index).toBe(70);
  });
});
