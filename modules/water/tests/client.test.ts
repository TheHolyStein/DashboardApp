import { runClientContractSuite } from '@dash/module-kit/client';
import client from '../client/index.js';

runClientContractSuite(client, {
  moduleDir: import.meta.dirname + '/..',
  tileFixture: 'tile',
  // detailFixture: 'detail',   // fixtures/detail.json when the detail view needs different data than the tile
  // tileOnly: true,            // module without a Detail view
});
