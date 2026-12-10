import { runServerContractSuite } from '@dash/module-kit/testing';
import server from '../server/index.js';
import { respondOk } from './helpers.js';

runServerContractSuite(server, { moduleDir: import.meta.dirname + '/..', happyHttp: respondOk });
