import { fireFilesLink, fireFilesTag, FIRE_FILES_EPISODES } from '@xtra/shared';
import { FireFilesService } from './fire-files';
describe('Fire Files campaign tags',()=>{
 it('uses the 14 rollout days with unique, consistent links',()=>{
  expect(FIRE_FILES_EPISODES).toHaveLength(14);
  expect(FIRE_FILES_EPISODES[0]).toMatchObject({episode:1,day:'2027-01-03'});
  expect(FIRE_FILES_EPISODES[13]).toMatchObject({episode:14,day:'2027-01-16'});
  const url=new URL(fireFilesLink('youtube',2));
  expect(fireFilesTag(url.searchParams.get('utm_source'),url.searchParams.get('utm_medium'),url.searchParams.get('utm_campaign'),url.searchParams.get('utm_content'))).toEqual({channel:'youtube',episode:2});
 });
 it.each(['ep00','ep15','ep2','ep02&email=x','ep02\n'])('rejects invalid content %s',content=>{
  expect(fireFilesTag('youtube','organic_social','fire_files_2027',content)).toBeNull();
 });
 it('never writes malformed tags',async()=>{
  const execute=jest.fn();const service=new FireFilesService({execute} as never,{} as never);
  await expect(service.record({source:'unknown',medium:'organic_social',campaign:'fire_files_2027',content:'ep02'})).rejects.toThrow();
  expect(execute).not.toHaveBeenCalled();
 });
 it('records a valid tag using the aggregate query only',async()=>{
  const execute=jest.fn().mockResolvedValue({rows:[]});const service=new FireFilesService({execute} as never,{} as never);
  await expect(service.record({source:'youtube',medium:'organic_social',campaign:'fire_files_2027',content:'ep02'})).resolves.toEqual({ok:true});
  expect(execute).toHaveBeenCalledTimes(1);
 });
});
