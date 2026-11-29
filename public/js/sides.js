/* Which player is shown on which side of the scoreboard, and which keys score for a side.
   Every scoring key means a side of the screen, never a fixed player, so it always scores for
   whoever is shown there: after Swap sides, and after the automatic end changes. */

// Player shown on the left: players change ends every game (state.ends), and Swap sides flips it.
export const leftPlayer=(state,flip)=>state?(state.ends^(flip?1:0)):0;
export const playerOnSide=(state,flip,side)=>side===0?leftPlayer(state,flip):1-leftPlayer(state,flip);

// 0 is the left side, 1 the right. Clickers send PageUp and PageDown.
export const SIDE_KEYS={
  ArrowLeft:0,PageUp:0,a:0,A:0,'1':0,
  ArrowRight:1,PageDown:1,l:1,L:1,'2':1,
};
