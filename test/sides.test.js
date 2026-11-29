import {test} from 'node:test';
import assert from 'node:assert/strict';
import {replay, normalizeConfig} from '../public/js/scoring.js';
import {playerOnSide, SIDE_KEYS} from '../public/js/sides.js';

const cfg=normalizeConfig({bestOf:3});
// The player a key scores for, given the match log and whether Swap sides is on.
const scores=(key,log,flip)=>playerOnSide(replay(cfg,log),flip,SIDE_KEYS[key]);

test('every scoring key means a side of the screen, so 1 and 2 follow Swap sides', ()=>{
  for(const k of ['1','ArrowLeft','a','PageUp']){ assert.equal(scores(k,'',false),0,k); assert.equal(scores(k,'',true),1,k); }
  for(const k of ['2','ArrowRight','l','PageDown']){ assert.equal(scores(k,'',false),1,k); assert.equal(scores(k,'',true),0,k); }
});

test('side keys follow the automatic end changes too', ()=>{
  const game2='0'.repeat(11)+'n';                        // players change ends for game 2
  assert.equal(scores('1',game2,false),1);
  assert.equal(scores('1',game2,true),0);
  const decider=game2+'1'.repeat(11)+'n';                 // game 3, back at the first ends
  assert.equal(scores('1',decider,false),0);
  assert.equal(scores('1',decider+'00000',false),1);      // and they change again at 5 in the decider
});
