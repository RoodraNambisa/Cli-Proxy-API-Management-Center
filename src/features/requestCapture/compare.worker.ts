import { compare, type CompareInput } from './compare';

self.onmessage = (event: MessageEvent<CompareInput>) => {
  self.postMessage(compare(event.data));
};
