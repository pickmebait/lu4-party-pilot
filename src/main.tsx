import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import Root from './Root'
import './donate-button.css'
import './styles.css'
import './landing.css'
import './mobile.css'
import './newyear.css'
import './demo.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
