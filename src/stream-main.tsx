import React from 'react'
import ReactDOM from 'react-dom/client'
import { StreamStudioApp } from './components/stream/StreamStudioApp'
import { AirPlayPlayer } from './components/stream/AirPlayStudio'
import './index.css'

const showAirPlayPlayer = window.location.hash === '#airplay-player'
if (showAirPlayPlayer) document.title = 'Eclipse AirPlay'

ReactDOM.createRoot(document.getElementById('stream-root')!).render(
  <React.StrictMode>
    {showAirPlayPlayer ? <AirPlayPlayer /> : <StreamStudioApp />}
  </React.StrictMode>
)
