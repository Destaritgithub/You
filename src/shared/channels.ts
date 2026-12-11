// Internal IPC channel names shared between the main process and the player /
// shell preloads. Kept in one place so both sides never drift apart.

export const CH = {
  // student video view <-> main
  PLAYER_GET_INIT: 'cvc:player:getInit', // invoke  (view -> main)
  PLAYER_STATUS: 'cvc:player:status', // send    (view -> main)
  PLAYER_COMMAND: 'cvc:player:command', // send    (main -> view)

  // player window chrome (shell) <-> main
  SHELL_STATE: 'cvc:shell:state', // send    (main -> shell)
  SHELL_CHROME_HEIGHT: 'cvc:shell:chromeHeight', // send    (shell -> main)
  SHELL_ACTION: 'cvc:shell:action', // invoke  (shell -> main)

  // main -> admin window
  ADMIN_PLAYER_STATUS: 'player:status',
  ADMIN_WINDOW_STATE: 'player:windowState'
} as const
