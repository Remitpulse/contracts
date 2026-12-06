-- Synthetic Stellar Testnet ledger snapshot for `npm run treasury:audit`.
-- Build it with: node examples/build-ledger.mjs
-- Every key and envelope below was derived from fixed throwaway seeds and
-- signed for the Testnet network passphrase only. See examples/README.md.
--
-- Totals: available 20000000 + reserved 5000000 = liabilities 25000000 stroops,
-- matching examples/testnet-reconciliation.json.

CREATE TABLE player (id TEXT PRIMARY KEY, testnet INTEGER NOT NULL, wallet TEXT);
CREATE TABLE entry (player TEXT NOT NULL, kind TEXT NOT NULL, amount INTEGER NOT NULL, detail TEXT);
CREATE TABLE deposit (hash TEXT PRIMARY KEY, player TEXT NOT NULL, credited INTEGER NOT NULL, amount TEXT NOT NULL, wallet TEXT);
CREATE TABLE signed_deposit (hash TEXT PRIMARY KEY, xdr TEXT NOT NULL);
CREATE TABLE failed_deposit (hash TEXT PRIMARY KEY);
CREATE TABLE withdrawal (hash TEXT PRIMARY KEY, player TEXT NOT NULL, pending INTEGER NOT NULL, amount TEXT NOT NULL, xdr TEXT);

INSERT INTO player VALUES
  ('alice', 12000000, 'GCATS5YOVB6ROX2WUNKGNQ2MP3GMXDMKSG2O4N5CLX3A6W4PZGZZI55U'),
  ('bob', 8000000, 'GDWUSKGGFDI4FRXK5EBTRECZSVQSSWJHHJOGH6JWG3AUMFFMQ435DIAG');

-- Credited deposits (already on chain) and their ledger entries.
INSERT INTO deposit VALUES
  ('c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1', 'alice', 1, '12000000', 'GCATS5YOVB6ROX2WUNKGNQ2MP3GMXDMKSG2O4N5CLX3A6W4PZGZZI55U'),
  ('c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2', 'bob', 1, '13000000', 'GDWUSKGGFDI4FRXK5EBTRECZSVQSSWJHHJOGH6JWG3AUMFFMQ435DIAG');
INSERT INTO entry VALUES
  ('alice', 'Testnet deposit', 12000000, 'c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1'),
  ('bob', 'Testnet deposit', 13000000, 'c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2c2');

-- A pending deposit from alice to the treasury, signed by her wallet.
INSERT INTO deposit VALUES ('48860aa6ea2cc3516bc86c82b2e07f0b58ca01a71a76502de11e12d83ad1cb67', 'alice', 0, '2500000', 'GCATS5YOVB6ROX2WUNKGNQ2MP3GMXDMKSG2O4N5CLX3A6W4PZGZZI55U');
INSERT INTO signed_deposit VALUES ('48860aa6ea2cc3516bc86c82b2e07f0b58ca01a71a76502de11e12d83ad1cb67', 'AAAAAgAAAACBOXcOqH0XX1ajVGbDTH7My42KkbTuN6Jd9g9bj8mzlAAAAGQAAAAAAAAAZQAAAAEAAAAAAAAAAAAAAABw29iAAAAAAAAAAAEAAAAAAAAAAQAAAACKiOPddAnxlf1S2y08ul1yymcJvx2UEhvzdIgBtA9vXAAAAAAAAAAAACYloAAAAAAAAAABj8mzlAAAAEBnHD17D8NGpITuKKEKCvCW/X2iTYcfvy8jWV85o+Dln5LoZf4bA6OQLgUlES52w6TDcvWd2p6C+IRcjc0ENncL');

-- A pending withdrawal to bob, signed by the treasury, with its reservation.
INSERT INTO withdrawal VALUES ('3f807686637fb9753b2f33bb5d3eca6dd220fc0831cc8929b9db66b6d8baf58f', 'bob', 1, '5000000', 'AAAAAgAAAACKiOPddAnxlf1S2y08ul1yymcJvx2UEhvzdIgBtA9vXAAAAGQAAAAAAAAAZQAAAAEAAAAAAAAAAAAAAABw29iAAAAAAAAAAAEAAAAAAAAAAQAAAADtSSjGKNHCxurpAziQWZVhKVknOlxj+TY2wUYUrIc30QAAAAAAAAAAAExLQAAAAAAAAAABtA9vXAAAAEATs1MK2oK9gvars4GS7D8xnYygLuD4S7QtsYl7YS8dmz1Nzc6Zi+I1Gru3UStciaChtHL8MGvoFXooWZOZNFwD');
INSERT INTO entry VALUES ('bob', 'Withdrawal reserved', -5000000, '3f807686637fb9753b2f33bb5d3eca6dd220fc0831cc8929b9db66b6d8baf58f');
