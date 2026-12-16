import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveRegion } from '../src/lib/regions.mjs'
import { placeQuery, fallbackQuery } from '../online/geocode.mjs'

test('Places typed many ways find their state or country', () => {
  const name = (place, region) => resolveRegion(place, region)?.name
  assert.equal(name('Salem', 'Tamil Nadu, India'), 'India')
  assert.equal(name('Salem, Tamil Nadu, India', ''), 'India')
  assert.equal(name('Salem', 'Tamil Nadu'), 'India')
  assert.equal(name('Oslo, Norway', ''), 'Norway')
  assert.equal(name('Oslo', 'norway'), 'Norway')
  assert.equal(name('Avon', 'CT'), 'Connecticut')
  assert.equal(name('Avon, CT', ''), 'Connecticut')
  assert.equal(name('Death Valley', 'California'), 'California')
  assert.equal(name('Hartford', 'Connecticut, USA'), 'Connecticut')
  assert.equal(name('London', 'UK'), 'United Kingdom')
  assert.equal(name('Somewhere', ''), undefined)
})

test('Searches are tidy and have a simpler second try', () => {
  assert.equal(placeQuery('Oslo, Norway', 'Norway'), 'Oslo, Norway')
  assert.equal(placeQuery('Salem', 'Tamil Nadu, India'), 'Salem, Tamil Nadu, India')
  assert.equal(placeQuery('Avon', 'CT'), 'Avon, Connecticut, United States')
  assert.equal(placeQuery('Hartford', 'Connecticut, USA'), 'Hartford, Connecticut, USA')
  assert.equal(fallbackQuery('Salem', 'Tamil Nadu, India'), 'Salem, India')
  assert.equal(fallbackQuery('Avon', 'Connecticut'), 'Avon, Connecticut, United States')
  assert.equal(fallbackQuery('Arizona', 'Arizona'), 'Arizona, United States')
})
