'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {setup,final}=require('./runner_fixture.cjs');
const script=process.argv[2]||final;
const A='一位成年女性，原始提示词 A。',B='一位成年女性，原始提示词 B。';

test('normal final reply finishes without filling or sending an extra prompt',async()=>{
 const c=setup(script);await c.start([A]);await c.tick();await c.idle();
 assert.equal(c.runner.state.phase,'done');assert.equal(c.text,'');assert.deepEqual(c.fills,[A]);assert.deepEqual(c.sends,[A]);
});
test('final accepted send clears a webpage-restored unchanged script prompt',async()=>{
 const c=setup(script);await c.start([A]);await c.tick();c.setText(A);await c.idle();
 assert.equal(c.runner.state.phase,'done');assert.equal(c.text,'');assert.deepEqual(c.sends,[A]);assert.equal(c.runner.state.done,1);
});
test('cleanup never erases a user replacement draft typed after the last send',async()=>{
 const c=setup(script);await c.start([A]);await c.tick();c.userInput('这是我准备手动发送的下一条');await c.idle();
 assert.equal(c.text,'这是我准备手动发送的下一条');assert.deepEqual(c.sends,[A]);
});
test('same-text trusted human input after the send is preserved',async()=>{
 const c=setup(script);await c.start([A]);await c.tick();c.userInput(A);await c.idle();
 assert.equal(c.text,A);assert.deepEqual(c.sends,[A]);
});
test('edited then restored original text remains human-owned',async()=>{
 const c=setup(script);await c.start([A]);await c.tick();c.userInput('手动修改');c.userInput(A);await c.idle();
 assert.equal(c.text,A);assert.deepEqual(c.sends,[A]);
});
test('a failed send with neither clearing nor busy evidence retains unsent text and never retries',async()=>{
 const c=setup(script,{clearOnSend:false,busyOnSend:false});await c.start([A]);await c.tick();await c.tick(100);await c.tick(5001);
 assert.equal(c.text,A);assert.equal(c.runner.state.running,false);assert.deepEqual(c.sends,[A]);
});
test('cleanup does not mutate the composer while a reply is still busy',async()=>{
 const c=setup(script);await c.start([A]);await c.tick();c.setText(A);const clears=c.clears.length;await c.tick(100);
 assert.equal(c.text,A);assert.equal(c.clears.length,clears);assert.equal(c.runner.state.phase,'waiting');
});
test('adding an attachment protects the input and attachment from residual cleanup',async()=>{
 const c=setup(script);await c.start([A]);await c.tick();c.setText(A);c.setAttachments(true);const clears=c.clears.length;await c.idle();
 assert.equal(c.text,A);assert.equal(c.clears.length,clears);assert.equal(c.env.snapshot().attachments,true);
});
test('manual final confirmation removes only an unchanged accepted residual prompt',async()=>{
 const c=setup(script);await c.start([A]);await c.tick();c.setText(A);c.setBusy(false);c.runner.manualDone();
 assert.equal(c.runner.state.phase,'done');assert.equal(c.text,'');assert.deepEqual(c.sends,[A]);assert.equal(c.runner.state.done,1);
});
test('manual confirmation preserves a same-text human draft',async()=>{
 const c=setup(script);await c.start([A]);await c.tick();c.userInput(A);c.setBusy(false);c.runner.manualDone();
 assert.equal(c.text,A);assert.equal(c.runner.state.done,1);assert.deepEqual(c.sends,[A]);
});
test('unknown empty button on final reply never produces a probe or dummy prompt',async()=>{
 const c=setup(script);await c.start([A]);await c.tick();c.setEmptyControl('unknown');await c.idle(21);
 assert.equal(c.runner.state.phase,'done');assert.equal(c.text,'');assert.deepEqual(c.fills,[A]);assert.deepEqual(c.sends,[A]);
});
test('unknown empty button preserves the legitimate next-job probe and sends it exactly once',async()=>{
 const c=setup(script);await c.start([A,B]);await c.tick();c.setEmptyControl('unknown');await c.idle(11);
 assert.equal(c.text,B);assert.equal(c.runner.state.next,1);await c.tick();await c.tick(11);assert.equal(c.runner.state.phase,'cooldown');await c.tick();
 assert.deepEqual(c.sends,[A,B]);assert.deepEqual(c.fills,[A,B]);await c.idle(21);assert.equal(c.runner.state.phase,'done');assert.equal(c.text,'');
});
test('accepted stale text between jobs is cleared before the next prompt is filled',async()=>{
 const c=setup(script);await c.start([A,B]);await c.tick();c.setText(A);await c.idle();await c.tick();
 assert.deepEqual(c.sends,[A,B]);assert.deepEqual(c.fills,[A,B]);assert.equal(c.runner.state.done,2);
});
test('stopping an unsent script draft clears it and does not transmit it',async()=>{
 const c=setup(script);c.env.canSend=()=>false;await c.start([A]);await c.tick();assert.equal(c.text,A);c.runner.pause();
 assert.equal(c.text,'');assert.equal(c.runner.state.running,false);assert.deepEqual(c.sends,[]);
});
test('stopping an unsent human-edited same-text draft preserves it',async()=>{
 const c=setup(script);c.env.canSend=()=>false;await c.start([A]);await c.tick();c.userInput(A);c.runner.pause();
 assert.equal(c.text,A);assert.deepEqual(c.sends,[]);
});
test('moving to another chat prevents cleanup of coincidentally identical text',async()=>{
 const c=setup(script);await c.start([A]);await c.tick();c.setPath('/c/different');c.setText(A);await c.idle();
 assert.equal(c.text,A);assert.deepEqual(c.sends,[A]);
});
test('observed busy state is acceptance evidence when the webpage never cleared its stale draft',async()=>{
 const c=setup(script,{clearOnSend:false});await c.start([A]);await c.tick();assert.equal(c.text,A);c.setBusy(false);
 for(let n=0;n<5;n++)await c.tick(11);
 assert.equal(c.runner.state.phase,'done');assert.equal(c.text,'');assert.deepEqual(c.sends,[A]);
});
test('a late webpage echo after final completion is cleared during the bounded recovery window',async()=>{
 const c=setup(script);await c.start([A]);await c.tick();await c.idle();assert.equal(c.runner.state.phase,'done');
 c.setText(A);await c.tick(1);assert.equal(c.text,'');assert.deepEqual(c.sends,[A]);
});
test('late cleanup window does not erase newly typed matching human text',async()=>{
 const c=setup(script);await c.start([A]);await c.tick();await c.idle();c.userInput(A);await c.tick(1);
 assert.equal(c.text,A);assert.deepEqual(c.sends,[A]);
});
test('terminal cleanup expires instead of owning an editor indefinitely',async()=>{
 const c=setup(script);await c.start([A]);await c.tick();await c.idle();c.advance(120000);c.setText(A);await c.tick();
 assert.equal(c.text,A);assert.equal(c.runner.state.running,false);
});
test('a real user send action hands off text without clearing it before the page sends',async()=>{
 const c=setup(script);c.env.canSend=()=>false;await c.start([A]);await c.tick();assert.equal(c.text,A);c.runner.userSend();
 assert.equal(c.text,A);assert.equal(c.runner.state.running,false);assert.deepEqual(c.sends,[]);
});
test('noneditable restored content is not forcibly mutated during final cleanup',async()=>{
 const c=setup(script);await c.start([A]);await c.tick();c.setText(A);c.setEditable(false);const clears=c.clears.length;c.setBusy(false);await c.tick(20);
 assert.equal(c.text,A);assert.equal(c.clears.length,clears);
});
test('a legitimate identical next-job probe is not mistaken for the previous send residue',async()=>{
 const c=setup(script);await c.start([A,A]);await c.tick();c.setEmptyControl('unknown');await c.idle(11);assert.equal(c.text,A);
 await c.tick();await c.tick(11);await c.tick();assert.deepEqual(c.sends,[A,A]);assert.deepEqual(c.fills,[A,A]);
 await c.idle(21);assert.equal(c.runner.state.phase,'done');assert.equal(c.text,'');
});
test('long-running generation retains receipt ownership until completion rather than expiring at send time',async()=>{
 const c=setup(script,{timing:{timeout:1200000}});await c.start([A]);await c.tick();await c.tick(180000);assert.equal(c.runner.state.phase,'waiting');
 c.setText(A);await c.idle();assert.equal(c.runner.state.phase,'done');assert.equal(c.text,'');assert.deepEqual(c.sends,[A]);
});
test('the first accepted send from the root landing page follows its automatically created chat for cleanup',async()=>{
 const c=setup(script,{initialPath:'/'});await c.start([A]);await c.tick();c.setPath('/c/newly-created');c.setText(A);await c.idle();
 assert.equal(c.runner.state.phase,'done');assert.equal(c.text,'');assert.deepEqual(c.sends,[A]);
});
test('the first accepted send from a project landing page follows only its newly created project chat',async()=>{
 const c=setup(script,{initialPath:'/g/g-p-project-a/project'});await c.start([A]);await c.tick();c.setPath('/g/g-p-project-a/c/newly-created');c.setText(A);await c.idle();
 assert.equal(c.runner.state.phase,'done');assert.equal(c.text,'');assert.deepEqual(c.sends,[A]);
});
test('manual navigation from landing to an otherwise eligible chat revokes automatic cleanup ownership',async()=>{
 const c=setup(script,{initialPath:'/'});await c.start([A]);await c.tick();c.userNavigate('/c/newly-created');c.setText(A);const clears=c.clears.length;await c.idle();
 assert.equal(c.text,A);assert.equal(c.clears.length,clears);assert.deepEqual(c.sends,[A]);
});
