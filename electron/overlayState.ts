import type { AppSettings } from '../src/types/game'
import { identifyCrosshairGame } from '../src/services/gameCrosshairs'
import { resolveGameProfile, resolveProfileCrosshair } from '../src/services/gameProfiles'

export function buildOverlayData(settings: Partial<AppSettings>, game: {name:string;startTime?:number;exeName?:string}|null, pid=0, steamProfileUrl: string | null = null) {
  const roblox=Boolean(game && (game.name==='Roblox' || /^robloxplayer/i.test(game.exeName||''))), rocket=game?.name==='Rocket League'
  const profile=resolveGameProfile(settings.gameProfiles,game)
  const crosshair=resolveProfileCrosshair(settings,game,profile)
  const metrics=settings.overlayMetrics
  return {name:game?.name||'Desktop',exeName:game?.exeName,pid:game?pid:0,startTime:game?.startTime||0,positions:settings.overlayPositions,settings:{
    overlayGeneralAlwaysOn:settings.overlayGeneralAlwaysOn===true,
    performance:profile?.performance??settings.overlayPerformance===true,crosshair:crosshair.enabled,
    overlayCS2Stats:identifyCrosshairGame(game)==='cs2'&&settings.overlayCS2Stats===true,
    cps:profile?.cps??settings.overlayCps===true,robloxCps:roblox && settings.overlayRobloxCps===true,
    robloxTimer:roblox && settings.overlayRobloxTimer===true,robloxAntiAfk:roblox && settings.overlayRobloxAntiAfk===true,
    rlHud:rocket && settings.overlayRLHud===true,overlayRLSteam:rocket && settings.overlayRLSteam===true,
    overlayController:settings.overlayController===true,overlayRLController:rocket && settings.overlayRLController===true,
    overlayControllerStreamOnly:settings.overlayControllerStreamOnly===true,
    rlControllerSkin:settings.rlControllerSkin,rlControllerUrl:settings.rlControllerUrl,rlControllerScale:settings.rlControllerScale,
    metrics:profile?.overlayLayout&&metrics?{...metrics,layout:profile.overlayLayout}:metrics,crosshairConfig:crosshair.config,steamProfileUrl,
    rlScoreboardKeyCtrl:settings.rlScoreboardKeyCtrl,rlSteamAvatarScale:settings.rlSteamAvatarScale,
    overlayMedia:profile?.media??settings.overlayMedia===true,overlayMediaSource:settings.overlayMediaSource,
    overlayMediaAutoHide:settings.overlayMediaAutoHide,overlayMediaVisualizer:settings.overlayMediaVisualizer!==false,language:settings.language,
  }}
}

export function hasDesktopWidgets(data:any):boolean {
  const s=data?.settings||{},game=data?.name||data?.title
  if(!(game && game!=='Desktop') && s.overlayGeneralAlwaysOn!==true)return false
  return Boolean(s.overlayCS2Stats||s.performance||s.overlayPerformance||s.crosshair||s.overlayCrosshair||s.cps||s.overlayCps||s.robloxCps||s.overlayRobloxCps||s.robloxTimer||s.overlayRobloxTimer||s.rlHud||s.overlayRLHud||s.overlayRLSteam||s.overlayMedia||(!s.overlayControllerStreamOnly&&(s.overlayController||s.overlayRLController)))
}
