import React from 'react';
import { InteractiveTranscript } from '../InteractiveTranscript';
import { MetricInfoTip } from '../MetricInfoTip';
import { Seekable, formatTimeMSS } from './shared';

/**
 * SpeechSection — transcript plus filler, pace, pause and repetition cards.
 */
export function SpeechSection({ speechAnalysis }) {
  return (
    <>
                {/* SPEECH ANALYSIS DASHBOARD RESULTS */}
                {speechAnalysis && (
                  <section aria-labelledby="speech-heading" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                      <h2 id="speech-heading" className="section-title">Speech</h2>
                      <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
                        {speechAnalysis.average_transcription_confidence !== undefined && speechAnalysis.average_transcription_confidence !== null && (
                          <span className="num" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 13, color: 'var(--text-muted)' }}>
                            Transcript confidence {(speechAnalysis.average_transcription_confidence * 100).toFixed(1)}%
                            <MetricInfoTip
                              title="STT confidence"
                              formula="mean of Whisper's per-word probabilities"
                              limitation="This is the model's own average per-word probability — not a calibrated measure of transcription accuracy."
                            >
                              The average confidence score assigned to each transcribed word.
                            </MetricInfoTip>
                          </span>
                        )}
                        <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{`Whisper ${speechAnalysis.whisper_model || 'base'}`}</span>
                      </div>
                    </div>

                    {/* Transcript Card */}
                    <div className="metric-card">
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px', flexWrap: 'wrap', gap: 6 }}>
                        <h3 className="metric-title">
                          <span>Transcript</span>
                        </h3>
                        <span className="num" style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                          {speechAnalysis.wpm_data?.total_words || 0} words
                        </span>
                      </div>

                      <InteractiveTranscript speechAnalysis={speechAnalysis} />
                    </div>

                    {/* Metrics Grid: Filler Words, WPM, Long Pauses, Repetitions */}
                    <div className="metrics-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                      {/* Filler Words Card */}
                      <div className="metric-card">
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                          <h3 className="metric-title">
                            <span>Filler Words</span>
                            <MetricInfoTip
                              title="Filler words"
                              formula={`vocabulary: ${(speechAnalysis.filler_vocabulary || ['um', 'uh', 'like', 'you know', 'actually', 'basically']).join(', ')}; denominator: ${speechAnalysis.wpm_data?.total_words || 0} total words`}
                              limitation="Detected from the word-level transcript, not the audio. 'um'/'uh' always flag; 'like', 'actually', 'basically', 'you know' flag only in non-grammatical (filler) context via POS tagging."
                            >
                              Filler words detected using context so normal grammatical uses are not flagged.
                            </MetricInfoTip>
                          </h3>
                          <span className="num metric-count">
                            {speechAnalysis.filler_word_count} Detected
                          </span>
                        </div>

                        {(speechAnalysis.wpm_data?.total_words || 0) === 0 ? (
                          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                            Analysis unavailable — no words were transcribed from this recording, so no filler rate can be computed.
                          </p>
                        ) : speechAnalysis.filler_words && speechAnalysis.filler_words.length > 0 ? (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', maxHeight: '140px', overflowY: 'auto' }}>
                            {speechAnalysis.filler_words.map((item, idx) => (
                              <Seekable key={idx} t={item.timestamp} className="tag-row">
                                <span className="timecode">{formatTimeMSS(item.timestamp)}</span>
                                “{item.word}”
                              </Seekable>
                            ))}
                          </div>
                        ) : (
                          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                            None detected in {speechAnalysis.wpm_data?.total_words || 0} transcribed words —
                            {' '}({(speechAnalysis.filler_vocabulary || ['um', 'uh', 'like', 'you know', 'actually', 'basically']).map((w) => `"${w}"`).join(', ')}).
                          </p>
                        )}
                      </div>

                      {/* Speaking Speed WPM Card */}
                      <div className="metric-card">
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                          <h3 className="metric-title">
                            <span>Speaking Speed (WPM)</span>
                            <MetricInfoTip
                              title="Speaking speed (WPM)"
                              formula={`WPM = words ÷ (speaking duration ÷ 60); speaking duration excludes ${speechAnalysis.long_pause_threshold_seconds ?? 'long'}s+ silent gaps; rolling windows: ${speechAnalysis.wpm_window_seconds ?? 15}s wide, step ${speechAnalysis.wpm_window_step_seconds ?? 5}s`}
                              limitation="Word boundaries come from the speech model's timestamps; the final partial window divides by the full window length and reads low."
                            >
                              Words per minute of actual speaking time, excluding long silent pauses.
                            </MetricInfoTip>
                          </h3>
                          <strong className="num metric-figure">
                            {speechAnalysis.wpm_data?.overall_wpm || 0} WPM
                          </strong>
                        </div>

                        <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: '12px' }}>
                          <span>Speaking Duration: <strong>{speechAnalysis.wpm_data?.total_speaking_duration_seconds || 0}s</strong> (excludes long pauses)</span>
                        </div>

                        {/* Windowed WPM Timeline Bars */}
                        {speechAnalysis.wpm_data?.windowed_wpm && speechAnalysis.wpm_data.windowed_wpm.length > 0 && (
                          <div>
                            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', display: 'block', marginBottom: '6px', fontWeight: 600 }}>
                              Rolling {speechAnalysis.wpm_window_seconds ?? 15}s WPM Pacing
                            </span>
                            <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '4px' }}>
                              {speechAnalysis.wpm_data.windowed_wpm.map((win, idx) => (
                                <div key={idx} style={{
                                  background: 'var(--bg-subtle)',
                                  border: '1px solid var(--border-subtle)',
                                  padding: '4px 8px',
                                  borderRadius: '6px',
                                  fontSize: '0.72rem',
                                  textAlign: 'center',
                                  flexShrink: 0
                                }}>
                                  <div className="num" style={{ fontWeight: 500, color: win.wpm >= 110 && win.wpm <= 160 ? 'var(--text-primary)' : (win.wpm > 0 ? 'var(--warn)' : 'var(--text-muted)') }}>{win.wpm}</div>
                                  <div style={{ color: 'var(--text-muted)', fontSize: '0.65rem' }}>{win.window_start}s-{win.window_end}s</div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Long Pauses Card */}
                      <div className="metric-card">
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                          <h3 className="metric-title">
                            <span>Long Pauses</span>
                            <MetricInfoTip
                              title="Long pauses"
                              formula={`silent gap between consecutive words ≥ ${speechAnalysis.long_pause_threshold_seconds ?? '?'}s`}
                              limitation="Computed from word timestamps, so leading/trailing silence at the start and end of the recording is not counted as a pause."
                            >
                              Silence between consecutive words that meets or exceeds the pause threshold.
                            </MetricInfoTip>
                          </h3>
                          <span className="num metric-count">
                            {speechAnalysis.long_pauses?.length || 0} Pauses
                          </span>
                        </div>

                        {speechAnalysis.long_pauses && speechAnalysis.long_pauses.length > 0 ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '140px', overflowY: 'auto' }}>
                            {speechAnalysis.long_pauses.map((pause, idx) => (
                              <Seekable key={idx} t={pause.start_time} as="div" className="note-row">
                                <span className="timecode">{formatTimeMSS(pause.start_time)}</span>
                                <span style={{ flex: 1 }}>Silent until {formatTimeMSS(pause.end_time)}</span>
                                <span className="num" style={{ color: 'var(--text-secondary)' }}>{pause.duration}s pause</span>
                              </Seekable>
                            ))}
                          </div>
                        ) : (
                          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                            No pauses of {speechAnalysis.long_pause_threshold_seconds ?? '≥2.0'}s or longer between words.
                          </p>
                        )}
                      </div>

                      {/* Repetitions Card */}
                      <div className="metric-card">
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                          <h3 className="metric-title">
                            <span>Repetitions</span>
                            <MetricInfoTip
                              title="Repetitions"
                              formula="exact repeated words, and 2-4 word phrases re-occurring within a 10s window; overlapping matches deduplicated"
                              limitation="Exact matches only — common expressions and normal grammatical repetition are not flagged."
                            >
                              Repeated words or phrases spoken again within a ten-second window.
                            </MetricInfoTip>
                          </h3>
                          <span className="num metric-count">
                            {speechAnalysis.repetitions?.length || 0} Detected
                          </span>
                        </div>

                        {speechAnalysis.repetitions && speechAnalysis.repetitions.length > 0 ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '140px', overflowY: 'auto' }}>
                            {speechAnalysis.repetitions.map((rep, idx) => (
                              <Seekable key={idx} t={rep.timestamp} as="div" className="note-row">
                                <span className="timecode">{formatTimeMSS(rep.timestamp)}</span>
                                <span style={{ flex: 1, minWidth: 0 }}>"{rep.phrase}"</span>
                                <span className="num" style={{ color: 'var(--text-secondary)' }}>{rep.count}x</span>
                              </Seekable>
                            ))}
                          </div>
                        ) : (
                          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                            No word or phrase repetitions detected.
                          </p>
                        )}
                      </div>
                    </div>
                  </section>
                )}
    </>
  );
}

export default SpeechSection;
