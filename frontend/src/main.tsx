import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { AuthProvider } from './auth'
import { applyTheme, getInitialTheme } from './theme'
import { UnitsProvider } from './units'
import './styles.css'

applyTheme(getInitialTheme())

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <UnitsProvider>
          <App />
        </UnitsProvider>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
)
