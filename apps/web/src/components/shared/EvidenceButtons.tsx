import { Image as ImageIcon } from 'lucide-react';
import { Button } from '../ui/button';

type EvidenceType = 'CHECK_IN' | 'CHECK_OUT';

export function EvidenceButtons({
  evidence,
  expired,
  onSelect,
  size = 'md',
}: {
  evidence: EvidenceType[];
  expired: EvidenceType[];
  onSelect: (type: EvidenceType) => void;
  size?: 'sm' | 'md';
}) {
  return evidence.length || expired.length ? (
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
      {expired.map((type) => (
        <span key={type} className="text-sm text-muted">
          {type === 'CHECK_IN' ? 'Foto masuk' : 'Foto pulang'} dihapus (masa
          simpan berakhir)
        </span>
      ))}
    </div>
  ) : (
    <span className="text-sm text-muted">Foto tidak tersedia.</span>
  );
}
