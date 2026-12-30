import L from 'leaflet'
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png'
import markerIcon from 'leaflet/dist/images/marker-icon.png'
import markerShadow from 'leaflet/dist/images/marker-shadow.png'

/**
 * Leaflet's default marker images are referenced by URL at runtime, which
 * Vite doesn't bundle by default — pins showed up as broken images.
 * Import the assets so Vite emits them, then point the default icon at them.
 */
let configured = false

export function ensureLeafletIcon(): void {
  if (configured) return
  configured = true
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete (L.Icon.Default.prototype as any)._getIconUrl
  L.Icon.Default.mergeOptions({
    iconUrl: markerIcon,
    iconRetinaUrl: markerIcon2x,
    shadowUrl: markerShadow,
  })
}
