import { Image as ImageIcon } from 'lucide-react';
import { Button } from '../ui/button';

type EvidenceType = 'CHECK_IN' | 'CHECK_OUT';

export function EvidenceButtons({
  evidence,
  onSelect,
  size = 'md',
}: {
  evidence: EvidenceType[];
  onSelect: (type: EvidenceType) => void;
  size?: 'sm' | 'md';
}) {
  return evidence.length ? (
    <div className="flex flex-wrap gap-2">
      {evidence.map((type) => (
        <Button
          key={type}
          variant="secondary"
          size={size}
          onClick={() => onSelect(type)}
        >
          <ImageIcon size={15} aria-hidden="true" />
          {type === 'CHECK_IN' ? 'Foto masuk' : 'Foto pulang'}
        </Button>
      ))}
    </div>
  ) : (
    <span className="text-sm text-muted">Foto tidak tersedia.</span>
  );
}
