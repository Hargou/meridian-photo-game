import { useState } from 'react';
import type { YourPhoto } from '../../shared/types';
import type { DraftPhoto, WhenValue } from '../lib/images';
import { PlacePicker } from './PlacePicker';
import { TimeControls } from './TimeControls';

export function dateReady(draft: DraftPhoto): boolean {
  return draft.dateFromExif || draft.dateTouched;
}

export function placeReady(draft: DraftPhoto): boolean {
  return draft.lat != null && draft.lng != null;
}

function dateLabel(draft: DraftPhoto): string {
  if (!dateReady(draft)) return 'Needs a date';
  if (draft.dateFromExif && !draft.dateTouched) return 'Date from camera';
  if (draft.dateFromExif) return 'Date from camera';
  return 'Date entered';
}

function placeLabel(draft: DraftPhoto): string {
  if (!placeReady(draft)) return 'Needs a place';
  return draft.gpsFromExif ? 'Place from camera' : 'Place entered';
}

export function PhotoFields({
  previewUrl,
  when,
  onWhen,
  lat,
  lng,
  placeName,
  onPlace,
  dateText,
  placeText,
  allowDevice = false,
}: {
  previewUrl: string;
  when: WhenValue;
  onWhen: (when: WhenValue) => void;
  lat: number | null;
  lng: number | null;
  placeName: string;
  onPlace: (lat: number, lng: number, placeName: string) => void;
  dateText: string;
  placeText: string;
  allowDevice?: boolean;
}) {
  const dateBad = dateText.startsWith('Needs');
  const placeBad = placeText.startsWith('Needs');
  return (
    <div className="editor">
      <div className="editor-photo">
        <img src={previewUrl} alt="" />
      </div>
      <div className="badges">
        <span className={dateBad ? 'badge bad' : 'badge good'}>{dateText}</span>
        <span className={placeBad ? 'badge bad' : 'badge good'}>{placeText}</span>
      </div>
      {dateBad && <p className="hint">No date was saved in this photo. Set one — screenshots often need this.</p>}
      {placeBad && <p className="hint">On iPhone, tap Options → Location ON in the photo picker, or upload from the Files app.</p>}
      <TimeControls value={when} onChange={onWhen} />
      <div className="editor-map">
        <PlacePicker lat={lat} lng={lng} placeName={placeName} onChange={onPlace} allowDevice={allowDevice} testId="review-map" />
      </div>
    </div>
  );
}

export function ReviewBatch({
  drafts,
  failures,
  selected,
  onSelect,
  onChange,
  onRemove,
  onUpload,
  onDiscard,
  onReroll,
  uploading,
  progress,
}: {
  drafts: DraftPhoto[];
  failures: { name: string; error: string }[];
  selected: string;
  onSelect: (id: string) => void;
  onChange: (draft: DraftPhoto) => void;
  onRemove: (id: string) => void;
  onUpload: () => void;
  onDiscard: () => void;
  onReroll?: () => void;
  uploading: boolean;
  progress: string;
}) {
  const current = drafts.find((draft) => draft.localId === selected) ?? drafts[0];
  const ready = drafts.filter((draft) => dateReady(draft) && placeReady(draft)).length;
  const needs = drafts.length - ready;
  return (
    <div className="screen">
      <header className="mast">
        <p className="brand">Meridian</p>
        <button type="button" className="text-btn" onClick={onDiscard} disabled={uploading}>
          Back
        </button>
      </header>
      <div className="narrow">
        <p className="kicker">Review</p>
        <h1 className="title">Check the date and the place.</h1>
        <p className="lede">
          {ready} ready{needs ? ` · ${needs} still need a fix` : ''}. Only the picture is uploaded — not the camera’s location data.
        </p>
        {failures.length > 0 && (
          <ul className="failures">
            {failures.map((failure) => (
              <li key={failure.name}>{failure.error}</li>
            ))}
          </ul>
        )}
        <div className="film" role="list">
          {drafts.map((draft) => {
            const ok = dateReady(draft) && placeReady(draft);
            return (
              <button
                key={draft.localId}
                type="button"
                className={draft.localId === current?.localId ? 'thumb on' : 'thumb'}
                onClick={() => onSelect(draft.localId)}
              >
                <img src={draft.previewUrl} alt="" />
                <span className={ok ? 'dot good' : 'dot bad'} />
              </button>
            );
          })}
        </div>
        {current && (
          <PhotoFields
            key={current.localId}
            previewUrl={current.previewUrl}
            when={current.when}
            dateText={dateLabel(current)}
            placeText={placeLabel(current)}
            lat={current.lat}
            lng={current.lng}
            placeName={current.placeName}
            allowDevice
            onWhen={(when) => onChange({ ...current, when, dateTouched: true })}
            onPlace={(lat, lng, placeName) => onChange({ ...current, lat, lng, placeName, gpsFromExif: false })}
          />
        )}
        <div className="row-actions">
          {current && onReroll && (
            <button type="button" className="text-btn" onClick={onReroll} disabled={uploading}>
              Reroll this photo
            </button>
          )}
          {current && (
            <button type="button" className="text-btn danger" onClick={() => onRemove(current.localId)} disabled={uploading}>
              Remove this photo
            </button>
          )}
        </div>
      </div>
      <div className="startbar">
        <button type="button" className="btn btn-primary" disabled={uploading || ready < 1} onClick={onUpload}>
          {uploading ? progress : `Add ${ready} ${ready === 1 ? 'photo' : 'photos'}`}
        </button>
        {needs > 0 && !uploading && <p className="fine center">Photos that still need a fix stay here.</p>}
      </div>
    </div>
  );
}

export function EditServerPhoto({
  photo,
  onClose,
  onSave,
  onRemove,
  saving,
}: {
  photo: YourPhoto;
  onClose: () => void;
  onSave: (photo: YourPhoto) => void;
  onRemove: () => void;
  saving: boolean;
}) {
  const [draft, setDraft] = useState(photo);
  return (
    <div className="screen">
      <header className="mast">
        <p className="brand">Meridian</p>
        <button type="button" className="text-btn" onClick={onClose} disabled={saving}>
          Back
        </button>
      </header>
      <div className="narrow">
        <p className="kicker">Your roll</p>
        <h1 className="title">Fix this photo.</h1>
        <PhotoFields
          previewUrl={draft.url}
          when={{ year: draft.year, month: draft.month, day: draft.day, hour: draft.hour, minute: draft.minute }}
          dateText="Date set"
          placeText={draft.placeName || 'Place set'}
          lat={draft.lat}
          lng={draft.lng}
          placeName={draft.placeName}
          allowDevice
          onWhen={(when) => setDraft({ ...draft, ...when })}
          onPlace={(lat, lng, placeName) => setDraft({ ...draft, lat, lng, placeName })}
        />
      </div>
      <div className="startbar">
        <button type="button" className="btn btn-primary" disabled={saving} onClick={() => onSave(draft)}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className="btn btn-line" disabled={saving} onClick={onRemove}>
          Remove from the roll
        </button>
      </div>
    </div>
  );
}
