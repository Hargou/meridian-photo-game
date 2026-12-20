import { useState } from 'react';
import { formatWhen } from '../../shared/format';
import type { DraftPhoto } from '../lib/images';
import { PlacePicker } from './PlacePicker';
import { dateReady, placeReady } from './Review';
import { TimeControls } from './TimeControls';

export interface DealView {
  goal: number;
  accepted: number;
  remaining: number;
  card: DraftPhoto | null;
  note: string;
  busy: boolean;
  surprise: boolean;
}

function dateText(draft: DraftPhoto): string {
  if (!dateReady(draft)) return 'Needs a date';
  if (draft.dateFromExif && !draft.dateTouched) return 'Date from camera';
  return 'Date entered';
}

function placeText(draft: DraftPhoto): string {
  if (!placeReady(draft)) return 'Needs a place';
  if (draft.gpsFromExif) return 'Place from camera';
  return 'Place entered';
}

export function RouletteDeal({
  deal,
  onChange,
  onAccept,
  onSkip,
  onBack,
}: {
  deal: DealView;
  onChange: (card: DraftPhoto) => void;
  onAccept: () => void;
  onSkip: () => void;
  onBack: () => void;
}) {
  const card = deal.card;
  return (
    <div className="screen">
      <header className="mast">
        <p className="brand">Meridian</p>
        <button type="button" className="text-btn" data-testid="roulette-back" onClick={onBack}>
          Back
        </button>
      </header>
      <div className="narrow">
        <p className="kicker">Photo Roulette</p>
        {!card ? (
          <>
            <h1 className="title">{deal.note || 'Drawing…'}</h1>
            <p className="lede">
              Accepted {deal.accepted} of {deal.goal}.
            </p>
          </>
        ) : (
          <DealCard
            key={card.localId}
            card={card}
            index={deal.accepted + 1}
            goal={deal.goal}
            remaining={deal.remaining}
            busy={deal.busy}
            onChange={onChange}
            onAccept={onAccept}
            onSkip={onSkip}
          />
        )}
      </div>
    </div>
  );
}

function DealCard({
  card,
  index,
  goal,
  remaining,
  busy,
  onChange,
  onAccept,
  onSkip,
}: {
  card: DraftPhoto;
  index: number;
  goal: number;
  remaining: number;
  busy: boolean;
  onChange: (card: DraftPhoto) => void;
  onAccept: () => void;
  onSkip: () => void;
}) {
  const ready = dateReady(card) && placeReady(card);
  const [editing, setEditing] = useState(!ready);
  const when = card.when;
  return (
    <>
      <h1 className="title tight">
        Draw {index} of {goal}
      </h1>
      <p className="lede">Accept keeps this photo. Skip draws another from the batch you selected.</p>
      <div className="deal-photo" data-testid="roulette-card" data-name={card.name}>
        <img src={card.previewUrl} alt="" />
      </div>
      <div className="badges">
        <span className={dateReady(card) ? 'badge good' : 'badge bad'}>{dateText(card)}</span>
        <span className={placeReady(card) ? 'badge good' : 'badge bad'}>{placeText(card)}</span>
      </div>
      <p className="hint">{remaining > 0 ? `${remaining} still in the batch.` : 'This is the last photo in the batch.'}</p>
      <div className="deal-actions">
        <button type="button" className="btn btn-line" data-testid="roulette-skip" disabled={busy} onClick={onSkip}>
          Skip
        </button>
        <button type="button" className="btn btn-primary" data-testid="roulette-accept" disabled={!ready || busy} onClick={onAccept}>
          {busy ? 'Adding…' : 'Accept'}
        </button>
        {!ready && <p className="fine center">Add a date and a place, or skip and draw another from the batch.</p>}
      </div>
      {ready && !editing ? (
        <div className="deal-summary">
          <p>
            {card.placeName || 'Place set'}
            <span>
              {formatWhen(when.year, when.month, when.day, when.hour, when.minute)}
            </span>
          </p>
          <button type="button" className="text-btn" onClick={() => setEditing(true)}>
            Change date or place
          </button>
        </div>
      ) : (
        <>
          {!dateReady(card) && <p className="hint">No date was saved in this photo. Set one — screenshots often need this.</p>}
          {!placeReady(card) && (
            <p className="hint">On iPhone, tap Options → Location ON in the photo picker, or upload from the Files app.</p>
          )}
          <TimeControls value={when} onChange={(next) => onChange({ ...card, when: next, dateTouched: true })} />
          <div className="editor-map deal-map">
            <PlacePicker
              lat={card.lat}
              lng={card.lng}
              placeName={card.placeName}
              allowDevice
              testId="roulette-map"
              onChange={(lat, lng, placeName) => onChange({ ...card, lat, lng, placeName, gpsFromExif: false })}
            />
          </div>
        </>
      )}
    </>
  );
}
