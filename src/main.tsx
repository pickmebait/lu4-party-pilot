import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'
import './landing.css'
import './mobile.css'
import './market.css'
import './market-craft.css'
import './market-analytics.css'
import './newyear.css'
import './farm.css'
import './party-settings.css'
import './schedule-pult.css'
import './media.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
