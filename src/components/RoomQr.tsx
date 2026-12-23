import { encode } from 'uqr';
import { inviteUrl } from '../../shared/invite';

export function RoomQr({ code }: { code: string }) {
  const url = inviteUrl(code);
  const qr = encode(url, { ecc: 'M', border: 2 });
  const cells: { x: number; y: number }[] = [];
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) {
      if (qr.data[y]?.[x]) cells.push({ x, y });
    }
  }
  return (
    <svg
      className="room-qr"
      data-testid="room-qr"
      data-url={url}
      viewBox={`0 0 ${qr.size} ${qr.size}`}
      role="img"
      aria-label={`QR code to join room ${code}`}
      shapeRendering="crispEdges"
    >
      <rect width={qr.size} height={qr.size} fill="#fffdf8" />
      <g fill="#16141f">
        {cells.map((cell) => (
          <rect key={`${cell.x}-${cell.y}`} x={cell.x} y={cell.y} width={1} height={1} />
        ))}
      </g>
    </svg>
  );
}
