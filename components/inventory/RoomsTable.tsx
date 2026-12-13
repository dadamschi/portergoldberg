import type { PublicRoom } from '@/types'
import { groupRoomsByLevel } from '@/lib/inventory'

type RoomsTableProps = {
  rooms: PublicRoom[]
}

/**
 * Rooms & Dimensions, grouped by level (interior levels first, Roof Deck last).
 * `dimensionsRaw` is shown as printed on the plan. `confidence` is internal and never fetched.
 */
export function RoomsTable({ rooms }: RoomsTableProps) {
  const groups = groupRoomsByLevel(rooms)
  if (groups.length === 0) return null
  const showSqft = rooms.some((room) => typeof room.approxSqft === 'number')
  const columns = showSqft ? 3 : 2

  return (
    <div className="pg-rooms">
      <table className="pg-rooms-table">
        <caption className="sr-only">Rooms and dimensions by level</caption>
        <thead>
          <tr>
            <th scope="col">Room</th>
            <th scope="col">Dimensions</th>
            {showSqft && (
              <th scope="col" className="pg-rooms-num">
                Approx. Sq Ft
              </th>
            )}
          </tr>
        </thead>
        {groups.map((group) => (
          <tbody key={group.level}>
            <tr className="pg-rooms-level">
              <th scope="colgroup" colSpan={columns}>
                {group.level}
              </th>
            </tr>
            {group.rooms.map((room) => (
              <tr key={room._key}>
                <th scope="row">
                  <span className="pg-rooms-name">{room.name}</span>
                  {room.features && <span className="pg-rooms-features">{room.features}</span>}
                </th>
                <td className="pg-rooms-dims">{room.dimensionsRaw}</td>
                {showSqft && (
                  <td className="pg-rooms-num">
                    {typeof room.approxSqft === 'number' ? Math.round(room.approxSqft).toLocaleString('en-US') : '—'}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
      <p className="pg-rooms-note">Room dimensions are approximate and taken from the floor plan.</p>
    </div>
  )
}
