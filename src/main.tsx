import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import './index.css'
import App from './App'
import { PlannerProvider } from './store'
import { SyncProvider } from './sync'
import { CalendarProvider } from './calendar'

registerSW({ immediate: true })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PlannerProvider>
      <SyncProvider>
        <CalendarProvider>
          <App />
        </CalendarProvider>
      </SyncProvider>
    </PlannerProvider>
  </StrictMode>,
)
