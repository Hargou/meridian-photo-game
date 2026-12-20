import { useEffect, useRef, useState } from 'react';
import type { RoundSetting, Settings, TimerSetting, YourPhoto } from '../../shared/types';
import { ApiError } from '../lib/api';
import { preparePhoto, releaseDrafts, sample, type DraftPhoto } from '../lib/images';
import { useSession } from '../session';
import { Avatar, Mast, ScoringModal } from './Bits';
import { dateReady, EditServerPhoto, placeReady, ReviewBatch } from './Review';

const ROUNDS: RoundSetting[] = [5, 8, 10, 'all'];
const TIMERS: { value: TimerSetting; label: string }[] = [
  { value: 45, label: '45s' },
  { value: 60, label: '60s' },
  { value: 90, label: '90s' },
  { value: 0, label: 'None' },
];

export function Lobby() {
  const session = useSession();
  const state = session.state;
  const inputRef = useRef<HTMLInputElement>(null);
  const [chooser, setChooser] = useState<File[] | null>(null);
  const [processing, setProcessing] = useState<{ done: number; total: number } | null>(null);
  const [drafts, setDrafts] = useState<DraftPhoto[] | null>(null);
  const [failures, setFailures] = useState<{ name: string; error: string }[]>([]);
  const [selected, setSelected] = useState('');
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState('');
  const [editing, setEditing] = useState<YourPhoto | null>(null);
  const [saving, setSaving] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [copied, setCopied] = useState(false);
  const [scoring, setScoring] = useState(false);
  const [starting, setStarting] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const draftsRef = useRef<DraftPhoto[] | null>(null);
  draftsRef.current = drafts;

  useEffect(() => {
    return () => {
      if (draftsRef.current) releaseDrafts(draftsRef.current);
    };
  }, []);

  if (!state) return null;

  function discard() {
    if (drafts) releaseDrafts(drafts);
    setDrafts(null);
    setFailures([]);
    setChooser(null);
    session.send({ type: 'activity', activity: null });
  }

  async function processFiles(files: File[]) {
    setChooser(null);
    const queue = files.slice(0, 40);
    setProcessing({ done: 0, total: queue.length });
    session.send({ type: 'activity', activity: 'adding photos' });
    const next: DraftPhoto[] = [];
    const failed: { name: string; error: string }[] = [];
    for (let i = 0; i < queue.length; i++) {
      try {
        next.push(await preparePhoto(queue[i]));
      } catch (error) {
        failed.push({ name: queue[i].name, error: error instanceof Error ? error.message : 'Could not read that photo.' });
      }
      setProcessing({ done: i + 1, total: queue.length });
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
    session.send({ type: 'activity', activity: null });
    setProcessing(null);
    if (!next.length) {
      session.toast(failed[0]?.error || 'None of those photos could be read.');
      setFailures(failed);
      return;
    }
    setDrafts(next);
    setFailures(failed);
    const needs = next.find((draft) => !(dateReady(draft) && placeReady(draft)));
    setSelected((needs ?? next[0]).localId);
  }

  function takeFiles(list: FileList | File[]) {
    const files = [...list].filter((file) => file.type.startsWith('image/') || /\.(heic|heif|jpe?g|png|webp)$/i.test(file.name));
    if (!files.length) {
      session.toast('Choose photos from your camera roll.');
      return;
    }
    if (files.length > 40) session.toast('Using the first 40 photos.');
    if (files.length > 8) setChooser(files.slice(0, 40));
    else void processFiles(files);
  }

  async function uploadReady() {
    if (!drafts) return;
    const ready = drafts.filter((draft) => dateReady(draft) && placeReady(draft));
    if (!ready.length) return;
    setUploading(true);
    const leftover: DraftPhoto[] = drafts.filter((draft) => !(dateReady(draft) && placeReady(draft)));
    let done = 0;
    for (const draft of ready) {
      done += 1;
      setProgress(`Adding ${done} of ${ready.length}…`);
      try {
        await session.uploadPhoto(draft.blob, {
          ...draft.when,
          lat: draft.lat!,
          lng: draft.lng!,
          placeName: draft.placeName,
        });
        URL.revokeObjectURL(draft.previewUrl);
      } catch (error) {
        leftover.push(draft);
        session.toast(error instanceof ApiError ? error.message : 'A photo didn’t upload.');
      }
    }
    setUploading(false);
    setProgress('');
    if (leftover.length) {
      setDrafts(leftover);
      setSelected(leftover[0].localId);
    } else {
      setDrafts(null);
      setFailures([]);
    }
  }

  async function share() {
    if (!state) return;
    const link = `${location.origin}/?room=${state.code}`;
    const payload = { title: 'Join my Meridian room', text: `Room code ${state.code}`, url: link };
    try {
      if (navigator.share) {
        await navigator.share(payload);
        return;
      }
    } catch {
      return;
    }
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      session.toast('Couldn’t copy the link.');
    }
  }

  if (processing) {
    return (
      <div className="screen center-stage">
        <p className="kicker">Camera roll</p>
        <h1 className="title">Reading photos</h1>
        <p className="lede">
          {processing.done} of {processing.total}
        </p>
        <div className="bar">
          <span style={{ width: `${(processing.done / processing.total) * 100}%` }} />
        </div>
      </div>
    );
  }

  if (chooser) {
    const options = [5, 8, 10].filter((count) => count < chooser.length);
    return (
      <div className="screen">
        <header className="mast">
          <p className="brand">Meridian</p>
          <button type="button" className="text-btn" onClick={() => setChooser(null)}>
            Back
          </button>
        </header>
        <div className="narrow">
          <p className="kicker">Roulette</p>
          <h1 className="title">{chooser.length} photos selected.</h1>
          <p className="lede">Play a random handful, or keep the whole batch. The rest stay on your phone.</p>
          <div className="stack">
            {options.map((count) => (
              <button key={count} type="button" className="btn btn-line" onClick={() => void processFiles(sample(chooser, count))}>
                Pick {count} at random
              </button>
            ))}
            <button type="button" className="btn btn-primary" onClick={() => void processFiles(chooser)}>
              Use all {chooser.length}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (drafts) {
    return (
      <ReviewBatch
        drafts={drafts}
        failures={failures}
        selected={selected}
        onSelect={setSelected}
        onChange={(next) => setDrafts(drafts.map((draft) => (draft.localId === next.localId ? next : draft)))}
        onRemove={(id) => {
          const target = drafts.find((draft) => draft.localId === id);
          if (target) URL.revokeObjectURL(target.previewUrl);
          const next = drafts.filter((draft) => draft.localId !== id);
          if (!next.length) discard();
          else {
            setDrafts(next);
            if (selected === id) setSelected(next[0].localId);
          }
        }}
        onUpload={() => void uploadReady()}
        onDiscard={discard}
        uploading={uploading}
        progress={progress}
      />
    );
  }

  if (editing) {
    return (
      <EditServerPhoto
        photo={editing}
        saving={saving}
        onClose={() => setEditing(null)}
        onRemove={() => {
          void session.removePhoto(editing.id).then(() => setEditing(null)).catch((error: unknown) => {
            session.toast(error instanceof ApiError ? error.message : 'Could not remove that photo.');
          });
        }}
        onSave={(next) => {
          setSaving(true);
          void session
            .updatePhoto(next.id, {
              year: next.year,
              month: next.month,
              day: next.day,
              hour: next.hour,
              minute: next.minute,
              lat: next.lat,
              lng: next.lng,
              placeName: next.placeName,
            })
            .then(() => setEditing(null))
            .catch((error: unknown) => session.toast(error instanceof ApiError ? error.message : 'Could not save that photo.'))
            .finally(() => setSaving(false));
        }}
      />
    );
  }

  const humans = state.players.filter((player) => !player.isBot);
  const archive = state.players.find((player) => player.isBot);
  const link = `${location.origin}/?room=${state.code}`;

  function patch(partial: Partial<Settings>) {
    if (!state) return;
    session.send({ type: 'settings', settings: { ...state.settings, ...partial } });
  }

  return (
    <div className="screen">
      <Mast
        right={
          confirmLeave ? (
            <span className="leave-confirm">
              Leave?{' '}
              <button type="button" className="text-btn" onClick={() => setConfirmLeave(false)}>
                Stay
              </button>{' '}
              <button type="button" className="text-btn danger" onClick={session.leave}>
                Leave
              </button>
            </span>
          ) : (
            <button type="button" className="text-btn" onClick={() => setConfirmLeave(true)}>
              Leave
            </button>
          )
        }
      />
      <div className="lobby-grid">
        <section>
          <p className="kicker">Room</p>
          <h1 className="code" data-testid="room-code">
            {state.code.split('').map((char, index) => (
              <span key={`${char}${index}`}>{char}</span>
            ))}
          </h1>
          <div className="share-row">
            <button type="button" className="btn btn-line slim" onClick={() => void navigator.clipboard.writeText(state.code).then(() => session.toast('Code copied'))}>
              Copy code
            </button>
            <button type="button" className="btn btn-line slim" onClick={() => void share()}>
              {copied ? 'Link copied' : 'Share link'}
            </button>
          </div>
          <p className="fine">{link}</p>
          <h2 className="section-label">At the table</h2>
          <div className="players">
            {humans.map((player) => (
              <div key={player.id} className={player.connected ? 'player' : 'player dim'}>
                <Avatar name={player.name} color={player.color} />
                <div>
                  <strong>
                    {player.name}
                    {player.isYou ? ' · you' : ''}
                    {player.isHost ? ' · host' : ''}
                  </strong>
                  <small>
                    {player.photoCount} {player.photoCount === 1 ? 'photo' : 'photos'}
                    {player.activity ? ` · ${player.activity}` : ''}
                    {!player.connected ? ' · away' : ''}
                  </small>
                </div>
              </div>
            ))}
          </div>
          {archive && state.demo && (
            <p className="banner">The Archive brought {archive.photoCount} photographs. Guess every one — no second device needed.</p>
          )}
          {!state.demo && humans.length < 2 && (
            <p className="banner">You’re the only one here. You can still play your own photos as a solo practice, or share the code.</p>
          )}

          <h2 className="section-label">Settings</h2>
          {state.canControl ? (
            <div className="settings">
              <p className="seg-label">Rounds</p>
              <div className="seg" role="group" aria-label="Rounds">
                {ROUNDS.map((value) => (
                  <button key={String(value)} type="button" aria-pressed={state.settings.rounds === value} onClick={() => patch({ rounds: value })}>
                    {value === 'all' ? 'All' : value}
                  </button>
                ))}
              </div>
              <p className="seg-label">Timer</p>
              <div className="seg" role="group" aria-label="Timer">
                {TIMERS.map((timer) => (
                  <button key={timer.value} type="button" aria-pressed={state.settings.timerSec === timer.value} onClick={() => patch({ timerSec: timer.value })}>
                    {timer.label}
                  </button>
                ))}
              </div>
              <label className="toggle">
                <input type="checkbox" checked={state.settings.guessOwner} onChange={(event) => patch({ guessOwner: event.target.checked })} />
                <span>
                  <strong>Guess the owner</strong>
                  <small>Photo roulette bonus, +1,000. Best with a group.</small>
                </span>
              </label>
            </div>
          ) : (
            <p className="lede">
              {state.settings.rounds === 'all' ? 'All photos' : `${state.settings.rounds} rounds`} ·{' '}
              {state.settings.timerSec ? `${state.settings.timerSec}s` : 'no timer'}
              {state.settings.guessOwner ? ' · guess the owner' : ''}
            </p>
          )}
          <button type="button" className="text-btn" onClick={() => setScoring(true)}>
            How scoring works
          </button>
        </section>

        <section>
          <h2 className="section-label">Your roll</h2>
          <p className="lede">Other players see the photo during the round — never the date or the pin.</p>
          <button
            type="button"
            className={dragOver ? 'drop over' : 'drop'}
            onClick={() => inputRef.current?.click()}
            onDragOver={(event) => {
              event.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragOver(false);
              takeFiles(event.dataTransfer.files);
            }}
          >
            <strong>Add from camera roll</strong>
            <span>JPEG, PNG, WebP, or HEIC</span>
          </button>
          <input
            ref={inputRef}
            data-testid="photo-input"
            className="sr"
            type="file"
            accept="image/*,.heic,.heif"
            multiple
            onChange={(event) => {
              if (event.target.files) takeFiles(event.target.files);
              event.target.value = '';
            }}
          />
          {state.yourPhotos.length > 0 && (
            <div className="film" role="list">
              {state.yourPhotos.map((photo) => (
                <button key={photo.id} type="button" className="thumb" onClick={() => setEditing(photo)}>
                  <img src={photo.url} alt="" />
                  <span className="thumb-caption">{photo.placeName || photo.year}</span>
                </button>
              ))}
            </div>
          )}
          {state.yourPhotos.length === 0 && !archive && <p className="hint">The roll is empty. A handful of photos is enough for a game.</p>}
        </section>
      </div>
      <div className="startbar">
        {state.canControl ? (
          <button
            type="button"
            data-testid="start-game"
            className="btn btn-primary"
            disabled={starting || state.playablePhotos < 1}
            onClick={() => {
              setStarting(true);
              session.send({ type: 'start' });
              window.setTimeout(() => setStarting(false), 800);
            }}
          >
            {state.playablePhotos < 1 ? 'Add a photo to start' : `Start · ${state.plannedRounds} ${state.plannedRounds === 1 ? 'round' : 'rounds'}`}
          </button>
        ) : (
          <p className="waiting">Waiting for the host to start.</p>
        )}
        {state.canControl && state.playablePhotos > 0 && state.plannedRounds < state.playablePhotos && state.settings.rounds !== 'all' && (
          <p className="fine center">
            {state.playablePhotos} photos on the roll. This game plays {state.plannedRounds}.
          </p>
        )}
      </div>
      <ScoringModal open={scoring} onClose={() => setScoring(false)} />
    </div>
  );
}
