import { Layers3 } from 'lucide-react'
import { MapView } from '@/components/map-view'

function App() {
  return (
    <div className="flex h-dvh min-h-80 flex-col">
      <header className="flex h-16 shrink-0 items-center gap-3 bg-[#0b4c32] px-4 text-white sm:gap-4 sm:px-6">
        <span className="grid size-10 place-items-center rounded-lg bg-[#107343]">
          <Layers3 className="size-5" aria-hidden="true" />
        </span>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">AgroRisk AI</h1>
        <span className="border-l border-white/30 pl-3 text-sm text-[#d0e3d7] sm:pl-4 sm:text-base">
          Mapa interativo
        </span>
      </header>

      <main className="flex min-h-0 flex-1">
        <MapView
          initialCenter={[-63.9039, -8.7612]}
          initialZoom={9}
          locationLabel="Porto Velho, RO"
          styleUrl="https://tiles.openfreemap.org/styles/liberty"
        />
      </main>
    </div>
  )
}

export default App
