import test from 'node:test';
import assert from 'node:assert/strict';
import {defineExtension,defineTool} from '@earendil-works/pi-durable';
import * as schema from '@earendil-works/pi-schema';
import {composeResources} from '../src/runtime.js';

test('resource composition preserves module identity and adds only supplied capabilities',()=>{
 const tool=defineTool({name:'composition_fixture',description:'fixture',parameters:schema.obj({}),replay:'safe',execute:async()=>({output:[]})});
 const base=defineExtension({name:'bob.resources',tools:[]});
 const addition=defineExtension({name:'fixture.addition',tools:[tool]});
 const composed=composeResources(base,[addition]);
 assert.equal(composed.name,base.name);
 assert.deepEqual(composed.tools,[tool]);
 assert.deepEqual(base.tools,[]);
 assert.deepEqual(composed.sections,[]);
});
