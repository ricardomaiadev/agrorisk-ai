import { Crosshair, MapPin, RotateCcw } from 'lucide-react'
import type { LngLat, Map as LibreMap, MapMouseEvent } from 'maplibre-gl'
import maplibre from 'maplibre-gl/dist/maplibre-gl-csp.js'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-csp-worker.js?url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'

maplibre.setWorkerUrl(workerUrl)

const coordinateFormat = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 5,
  maximumFractionDigits: 5,
})

type MapViewProps = {
  initialCenter: [longitude: number, latitude: number]
  initialZoom: number
  locationLabel: string
  styleUrl: string
}

export function MapView({ initialCenter, initialZoom, locationLabel, styleUrl }: MapViewProps) {
  const [longitude, latitude] = initialCenter
  const container = useRef<HTMLDivElement>(null)
  const map = useRef<LibreMap>(null)
  const [coordinate, setCoordinate] = useState<LngLat | null>(null)
  const [mapError, setMapError] = useState(false)

  useEffect(() => {
    if (!container.current) return

    let instance: LibreMap
    try {
      instance = new maplibre.Map({
        container: container.current,
        style: styleUrl,
        center: [longitude, latitude],
        zoom: initialZoom,
        attributionControl: {
          customAttribution: '<a href="https://maplibre.org/">MapLibre</a>',
        },
        locale: {
          'Map.Title': 'Mapa interativo',
          'NavigationControl.ZoomIn': 'Ampliar mapa',
          'NavigationControl.ZoomOut': 'Reduzir mapa',
          'NavigationControl.ResetBearing': 'Orientar para o norte',
          'AttributionControl.ToggleAttribution': 'Alternar atribuição do mapa',
        },
      })
    } catch {
      const frame = requestAnimationFrame(() => setMapError(true))
      return () => cancelAnimationFrame(frame)
    }

    map.current = instance
    instance.addControl(new maplibre.NavigationControl(), 'top-right')
    instance.addControl(new maplibre.ScaleControl({ unit: 'metric' }), 'bottom-left')

    const selectCoordinate = ({ lngLat }: MapMouseEvent) => setCoordinate(lngLat.wrap())
    const clearError = () => setMapError(false)
    const showError = () => {
      if (!instance.isStyleLoaded()) setMapError(true)
    }

    instance.on('click', selectCoordinate)
    instance.on('load', clearError)
    instance.on('error', showError)

    return () => {
      instance.off('click', selectCoordinate)
      instance.off('load', clearError)
      instance.off('error', showError)
      instance.remove()
      map.current = null
    }
  }, [initialZoom, latitude, longitude, styleUrl])

  function resetCamera() {
    map.current?.easeTo({ center: [longitude, latitude], zoom: initialZoom, bearing: 0, pitch: 0 })
  }

  return (
    <section className="flex min-h-0 w-full flex-col" aria-label="Visualização cartográfica">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-background px-4 py-2 sm:px-6">
        <div className="flex items-center gap-2 text-sm font-semibold text-primary sm:text-base">
          <MapPin className="size-4 shrink-0" aria-hidden="true" />
          <span>{locationLabel}</span>
        </div>
        <Button type="button" variant="outline" className="border-primary/40 text-primary" onClick={resetCamera}>
          <RotateCcw aria-hidden="true" />
          Voltar à posição inicial
        </Button>
      </div>

      <div className="relative min-h-0 flex-1 bg-[#e7eee4]">
        <div className="absolute inset-0">
          <div ref={container} className="map-view h-full w-full" />
        </div>
        {mapError && (
          <p role="alert" className="pointer-events-none absolute inset-x-12 top-4 mx-auto w-fit rounded-md bg-background px-3 py-2 text-center text-sm shadow">
            Não foi possível carregar o mapa-base.
          </p>
        )}
      </div>

      <footer className="flex min-h-10 shrink-0 items-center gap-2 border-t border-border bg-background px-4 py-2 text-sm sm:px-6">
        <Crosshair className="size-4 shrink-0 text-primary" aria-hidden="true" />
        <output aria-live="polite" className="flex flex-wrap gap-x-5 tabular-nums">
          {coordinate ? (
            <>
              <span>Latitude <strong>{coordinateFormat.format(coordinate.lat)}°</strong></span>
              <span>Longitude <strong>{coordinateFormat.format(coordinate.lng)}°</strong></span>
            </>
          ) : 'Clique no mapa para ver as coordenadas.'}
        </output>
      </footer>
    </section>
  )
}
