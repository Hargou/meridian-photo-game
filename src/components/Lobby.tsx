import { useEffect, useRef, useState } from 'react';
import type { RoundSetting, Settings, YourPhoto } from '../../shared/types';
import { readExif } from '../../shared/exif';
import { drawSmart, slotCount } from '../../shared/roulette';
import { ApiError } from '../lib/api';
import { preparePhoto, releaseDrafts, type DraftPhoto } from '../lib/images';
import { useSession } from '../session';
import { Avatar, Mast, ScoringModal } from './Bits';
import { dateReady, EditServerPhoto, placeReady, ReviewBatch } from './Review';
import { TimerField } from './TimerField';

const ROUNDS: RoundSetting[] = [5, 8, 10, 'all'];
const ACCEPT = 'image/*,image/heic,image/heif,.heic,.heif';
const IOS_TIP = 'On iPhone, tap Options → Location ON in the photo picker, or upload from the Files app.';
const SCAN_CAP = 120;

interface Scanned {
  id: string;
  file: File;
  hasDate: boolean;
  hasGps: boolean;
}

export function Lobby() {
  const session = useSession();
  const state = session.state;
  const inputRef = useRef<HTMLInputElement>(null);
  const rouletteRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const poolRef = useRef<Scanned[]>([]);
  const [chooser, setChooser] = useState<File[] | null>(null);
  const [processing, setProcessing] = useState<{ done: number; total: number; phase: 'scan' | 'prepare' | 'upload' } | null>(null);
  const [blind, setBlind] = useState(true);
  const [gpsMiss, setGpsMiss] = useState(false);
  const [canReroll, setCanReroll] = useState(false);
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
    setCanReroll(false);
    poolRef.current = [];
    session.send({ type: 'activity', activity: null });
  }

  async function uploadList(items: DraftPhoto[]): Promise<DraftPhoto[]> {
    const leftover: DraftPhoto[] = [];
    for (let i = 0; i < items.length; i++) {
      const draft = items[i];
      setProcessing({ done: i, total: items.length, phase: 'upload' });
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
    return leftover;
  }

  async function processFiles(files: File[]) {
    setChooser(null);
    setCanReroll(false);
    poolRef.current = [];
    const queue = files.slice(0, 40);
    setProcessing({ done: 0, total: queue.length, phase: 'prepare' });
    session.send({ type: 'activity', activity: 'adding photos' });
    const next: DraftPhoto[] = [];
    const failed: { name: string; error: string }[] = [];
    for (let i = 0; i < queue.length; i++) {
      try {
        next.push(await preparePhoto(queue[i]));
      } catch (error) {
        failed.push({ name: queue[i].name, error: error instanceof Error ? error.message : 'Could not read that photo.' });
      }
      setProcessing({ done: i + 1, total: queue.length, phase: 'prepare' });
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
    setGpsMiss(next.some((draft) => !draft.gpsFromExif));
    const needs = next.find((draft) => !(dateReady(draft) && placeReady(draft)));
    setSelected((needs ?? next[0]).localId);
  }

  async function scanFile(file: File, index: number): Promise<Scanned> {
    try {
      const found = await readExif(file);
      return {
        id: `${index}:${file.name}:${file.size}:${file.lastModified}`,
        file,
        hasDate: found.year != null && found.month != null && found.day != null && found.hour != null && found.minute != null,
        hasGps: found.lat != null && found.lng != null,
      };
    } catch {
      return { id: `${index}:${file.name}:${file.size}`, file, hasDate: false, hasGps: false };
    }
  }

  async function runRoulette(files: File[], count: number, surprise: boolean) {
    setChooser(null);
    const images = imageFiles(files).slice(0, SCAN_CAP);
    if (!images.length) {
      session.toast('Choose photos from your camera roll.');
      return;
    }
    if (files.length > SCAN_CAP) session.toast(`Scanning the first ${SCAN_CAP} photos.`);
    if (count < 1) {
      session.toast('This roll is full.');
      return;
    }
    setProcessing({ done: 0, total: images.length, phase: 'scan' });
    session.send({ type: 'activity', activity: 'adding photos' });
    const scanned: Scanned[] = [];
    for (let i = 0; i < images.length; i++) {
      scanned.push(await scanFile(images[i], i));
      setProcessing({ done: i + 1, total: images.length, phase: 'scan' });
    }
    const winners = drawSmart(scanned, count);
    const winnerIds = new Set(winners.map((item) => item.id));
    poolRef.current = scanned.filter((item) => !winnerIds.has(item.id));
    const prepared: DraftPhoto[] = [];
    const failed: { name: string; error: string }[] = [];
    const queue = [...winners];
    setProcessing({ done: 0, total: Math.max(1, queue.length), phase: 'prepare' });
    let preparedCount = 0;
    while (queue.length && prepared.length < count) {
      const item = queue.shift();
      if (!item) break;
      try {
        prepared.push(await preparePhoto(item.file));
      } catch (error) {
        failed.push({ name: item.file.name, error: error instanceof Error ? error.message : 'Could not read that photo.' });
        const extra = drawSmart(poolRef.current, 1)[0];
        if (extra) {
          poolRef.current = poolRef.current.filter((candidate) => candidate.id !== extra.id);
          queue.push(extra);
        }
      }
      preparedCount += 1;
      setProcessing({ done: preparedCount, total: Math.max(preparedCount, count), phase: 'prepare' });
    }
    session.send({ type: 'activity', activity: null });
    if (!prepared.length) {
      setProcessing(null);
      setCanReroll(false);
      session.toast(failed[0]?.error || 'None of those photos could be read.');
      setFailures(failed);
      return;
    }
    setGpsMiss(prepared.some((draft) => !draft.gpsFromExif));
    setCanReroll(true);
    const complete = prepared.filter((draft) => dateReady(draft) && placeReady(draft));
    const incomplete = prepared.filter((draft) => !(dateReady(draft) && placeReady(draft)));
    if (surprise && complete.length) {
      const leftover = await uploadList(complete);
      const review = [...leftover, ...incomplete];
      setProcessing(null);
      setFailures(failed);
      if (!review.length) {
        setDrafts(null);
        setCanReroll(poolRef.current.length > 0);
        return;
      }
      setDrafts(review);
      setSelected(review.find((draft) => !(dateReady(draft) && placeReady(draft)))?.localId ?? review[0].localId);
      return;
    }
    setProcessing(null);
    setDrafts(prepared);
    setFailures(failed);
    setSelected((incomplete[0] ?? prepared[0]).localId);
  }

  async function reroll(localId: string) {
    const next = drawSmart(poolRef.current, 1)[0];
    if (!next) {
      session.toast('No more photos left in that batch.');
      return;
    }
    poolRef.current = poolRef.current.filter((item) => item.id !== next.id);
    const current = draftsRef.current ?? [];
    const previous = current.find((draft) => draft.localId === localId);
    setProcessing({ done: 0, total: 1, phase: 'prepare' });
    try {
      const draft = await preparePhoto(next.file);
      if (previous) URL.revokeObjectURL(previous.previewUrl);
      const without = current.filter((item) => item.localId !== localId);
      if (!draft.gpsFromExif) setGpsMiss(true);
      if (blind && dateReady(draft) && placeReady(draft)) {
        const leftover = await uploadList([draft]);
        setProcessing(null);
        const nextDrafts = [...without, ...leftover];
        if (!nextDrafts.length) {
          setDrafts(null);
          setFailures([]);
          return;
        }
        setDrafts(nextDrafts);
        setSelected(nextDrafts[0].localId);
        return;
      }
      setProcessing(null);
      const nextDrafts = [...without, draft];
      setDrafts(nextDrafts);
      setSelected(draft.localId);
    } catch (error) {
      setProcessing(null);
      session.toast(error instanceof Error ? error.message : 'Could not read that photo.');
    }
  }

  function takeFiles(list: FileList | File[]) {
    const files = imageFiles(list);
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
        <h1 className="title">
          {processing.phase === 'scan' ? 'Scanning the roll' : processing.phase === 'upload' ? 'Adding photos' : 'Preparing photos'}
        </h1>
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
              <button key={count} type="button" className="btn btn-line" onClick={() => void runRoulette(chooser, count, false)}>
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
        onReroll={canReroll ? () => void reroll(selected) : undefined}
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
              <TimerField seconds={state.settings.timerSec} onChange={(timerSec) => patch({ timerSec })} />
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
            className="btn btn-primary"
            disabled={slotCount(state.settings.rounds, state.yourPhotos.length) < 1}
            onClick={() => rouletteRef.current?.click()}
          >
            Photo Roulette
          </button>
          <p className="fine roll-note">
            {slotCount(state.settings.rounds, state.yourPhotos.length) < 1
              ? 'This roll is full.'
              : `Select 10 or more. We’ll draw ${slotCount(state.settings.rounds, state.yourPhotos.length)} at random, preferring photos that already have a date and a place.`}
          </p>
          <label className="toggle">
            <input type="checkbox" checked={blind} onChange={(event) => setBlind(event.target.checked)} />
            <span>
              <strong>Surprise draw</strong>
              <small>If every drawn photo already has a date and a place, it goes straight onto the roll.</small>
            </span>
          </label>
          <button type="button" className="text-btn" onClick={() => folderRef.current?.click()}>
            Choose a folder
          </button>
          {gpsMiss && <p className="ios-tip">{IOS_TIP}</p>}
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
            accept={ACCEPT}
            multiple
            onChange={(event) => {
              if (event.target.files) takeFiles(event.target.files);
              event.target.value = '';
            }}
          />
          <input
            ref={rouletteRef}
            className="sr"
            type="file"
            accept={ACCEPT}
            multiple
            onChange={(event) => {
              if (event.target.files) void runRoulette([...event.target.files], slotCount(state.settings.rounds, state.yourPhotos.length), blind);
              event.target.value = '';
            }}
          />
          <input
            ref={folderRef}
            className="sr"
            type="file"
            accept={ACCEPT}
            multiple
            webkitdirectory=""
            onChange={(event) => {
              if (event.target.files) void runRoulette([...event.target.files], slotCount(state.settings.rounds, state.yourPhotos.length), blind);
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

function imageFiles(list: FileList | File[]): File[] {
  return [...list].filter((file) => file.type.startsWith('image/') || /\.(heic|heif|jpe?g|png|webp)$/i.test(file.name));
}
