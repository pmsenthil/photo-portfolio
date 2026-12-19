import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyChange, socialLink } from '../online/library.mjs'

test('Social links accept page links and usernames and store a clean https address', () => {
  const fb = (v) => socialLink('facebook', v)
  const ig = (v) => socialLink('instagram', v)
  assert.equal(fb(''), '')
  assert.equal(fb('   '), '')
  assert.equal(fb('https://www.facebook.com/pmsenthilphotography'), 'https://www.facebook.com/pmsenthilphotography')
  assert.equal(fb('facebook.com/pmsenthilphotography/'), 'https://www.facebook.com/pmsenthilphotography/')
  assert.equal(fb('http://m.facebook.com/pm.senthil#about'), 'https://www.facebook.com/pm.senthil')
  assert.equal(fb('https://fb.com/pmsenthil'), 'https://www.facebook.com/pmsenthil')
  assert.equal(fb('https://www.facebook.com/profile.php?id=1000'), 'https://www.facebook.com/profile.php?id=1000')
  assert.equal(fb('pm.senthil'), 'https://www.facebook.com/pm.senthil')
  assert.equal(ig('@pmsenthil_photography'), 'https://www.instagram.com/pmsenthil_photography/')
  assert.equal(ig('pmsenthil'), 'https://www.instagram.com/pmsenthil/')
  assert.equal(ig('https://instagram.com/pmsenthil?igsh=abc123'), 'https://www.instagram.com/pmsenthil')
  const yt = (v) => socialLink('youtube', v)
  assert.equal(yt('@pmsenthilphotography'), 'https://www.youtube.com/@pmsenthilphotography')
  assert.equal(yt('youtube.com/@pmsenthil?si=xyz'), 'https://www.youtube.com/@pmsenthil')
  assert.equal(yt('https://m.youtube.com/channel/UC123abc'), 'https://www.youtube.com/channel/UC123abc')
  assert.throws(() => yt('https://youtu.be.evil.example/x'), /Check the YouTube link/)
  assert.throws(() => yt('https://www.instagram.com/x'), /Check the YouTube link/)
})

test('Social links reject other websites, scripts and malformed addresses', () => {
  for (const bad of [
    'javascript:alert(1)',
    'https://evil.example/facebook.com',
    'https://facebook.com.evil.example/x',
    'https://notfacebook.com/x',
    'https://facebook.com',
    'https://user:pass@facebook.com/x',
    'https://facebook.com:8443/x',
    'data:text/html,hi',
    'two words',
    '.dots',
  ])
    assert.throws(() => socialLink('facebook', bad), /Check the Facebook link/, bad)
  assert.throws(() => socialLink('instagram', 'https://www.facebook.com/x'), /Check the Instagram link/)
})

test('Edit profile saves, changes and clears social links without touching other details', () => {
  const snapshot = {
    library: { profile: { name: 'PM', email: 'a@b.co', bio: 'Bio', tagline: 'Hi' }, albums: [] },
  }
  const base = { action: 'profile', email: 'a@b.co', bio: 'Bio', tagline: 'Hi' }
  applyChange(snapshot, { ...base, facebook: 'facebook.com/pm', instagram: '@pm', youtube: '@pmvideo' })
  assert.equal(snapshot.library.profile.youtube, 'https://www.youtube.com/@pmvideo')
  assert.equal(snapshot.library.profile.facebook, 'https://www.facebook.com/pm')
  assert.equal(snapshot.library.profile.instagram, 'https://www.instagram.com/pm/')
  assert.equal(snapshot.library.profile.name, 'PM')
  applyChange(snapshot, { ...base, facebook: '', instagram: '@pm' })
  assert.ok(!('facebook' in snapshot.library.profile))
  // Older Studio pages that send no social fields leave none behind.
  applyChange(snapshot, base)
  assert.ok(!('instagram' in snapshot.library.profile))
  assert.throws(() => applyChange(snapshot, { ...base, instagram: 'https://example.com/x' }))
})

test('Text message and WhatsApp numbers are tidied, US numbers get +1, and bad input is refused', async () => {
  const { phoneNumber } = await import('../online/library.mjs')
  const n = (v) => phoneNumber(v, 'number')
  assert.equal(n(''), '')
  assert.equal(n('(860) 555-0123'), '+18605550123')
  assert.equal(n('860.555.0123'), '+18605550123')
  assert.equal(n('1 860 555 0123'), '+18605550123')
  assert.equal(n('+91 98765 43210'), '+919876543210')
  for (const bad of ['555-0123', '123 4567 89', 'call me', '+0123456789', 'javascript:alert(1)', '+1234567890123456'])
    assert.throws(() => n(bad), { status: 400 })
})
