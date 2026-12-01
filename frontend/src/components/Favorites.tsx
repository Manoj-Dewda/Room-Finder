import { useState } from 'react';
import type { Listing } from '../api';
import { useFavorites } from '../hooks/useFavorites';
import { ListingCard } from './ListingCard';
import { ListingDrawer } from './ListingDrawer';

export function Favorites({ typicalError }: { typicalError: number }) {
  const { list, isSaved, toggle } = useFavorites();
  const [open, setOpen] = useState<Listing | null>(null);

  return (
    <section id="favourites" className="favourites" aria-labelledby="favourites-heading">
      <h2 id="favourites-heading">Favourites</h2>
      {list.length === 0 ? (
        <div className="empty">
          <p>Nothing saved yet.</p>
          <p className="muted">Tap the heart on a listing to keep it here — favourites stay on this device.</p>
        </div>
      ) : (
        <div className="grid">
          {list.map((l) => (
            <ListingCard
              key={l.id}
              listing={l}
              typicalError={typicalError}
              onOpen={setOpen}
              isFavorite={isSaved(l.id)}
              onToggleFavorite={toggle}
            />
          ))}
        </div>
      )}
      {open && <ListingDrawer listing={open} typicalError={typicalError} onClose={() => setOpen(null)} />}
    </section>
  );
}
