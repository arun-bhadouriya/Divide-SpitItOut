import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseSmsExpense,
  parseSpokenExpense,
  parseSpokenExpenses,
} from '../src/utils/smsParser.ts';

test('parseSmsExpense extracts INR amount, merchant, and food category', () => {
  const res = parseSmsExpense('Rs. 450.50 debited from A/c **1234 at Swiggy via UPI');
  assert.equal(res.amount, 450.5);
  assert.equal(res.currency, 'INR');
  assert.equal(res.description, 'Swiggy');
  assert.equal(res.category, 'food');
});

test('parseSmsExpense handles USD and suffix currency', () => {
  const usd = parseSmsExpense('Charged $24.99 at Uber for ride');
  assert.equal(usd.amount, 24.99);
  assert.equal(usd.currency, 'USD');
  assert.equal(usd.description, 'Uber');
  assert.equal(usd.category, 'travel');

  const suffix = parseSmsExpense('Paid 4000 rupees for hotel');
  assert.equal(suffix.amount, 4000);
  assert.equal(suffix.currency, 'INR');
  assert.equal(suffix.category, 'travel');
});

test('parseSpokenExpense normalizes spaced thousands and cleans filler words', () => {
  const res = parseSpokenExpense('I spent 4 000 rupees on dinner');
  assert.equal(res.amount, 4000);
  assert.equal(res.currency, 'INR');
  assert.equal(res.description, 'Dinner');
  assert.equal(res.category, 'food');
});

test('parseSpokenExpenses splits multi-expense dictation clauses', () => {
  const items = parseSpokenExpenses('Spent 450 on coffee and 1200 on Uber');
  assert.equal(items.length, 2);
  assert.equal(items[0].amount, 450);
  assert.equal(items[0].category, 'food');
  assert.equal(items[1].amount, 1200);
  assert.equal(items[1].category, 'travel');
});
