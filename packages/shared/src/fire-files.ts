export const FIRE_FILES_CAMPAIGN = 'fire_files_2027';
export const FIRE_FILES_CHANNELS = ['youtube', 'facebook', 'linkedin', 'instagram', 'tiktok'] as const;
export type FireFilesChannel = typeof FIRE_FILES_CHANNELS[number];
export const FIRE_FILES_EPISODES = ["January Can Get Hot","Business Can Get Hot","The Taxi Fare Puzzle","The Salon Restock","The School Uniform List","Supplier Day","The Grocery Basket","The Frozen Fridge","The Electricity Top-Up","The Delivery Run","Payday Before Payday","Tools of the Trade","Weekend Without Waste","The Next Trading Day"].map((title,index)=>({episode:index+1,day:`2027-01-${String(index+3).padStart(2,'0')}`,title}));
export function fireFilesTag(source: unknown, medium: unknown, campaign: unknown, content: unknown) {
  if (typeof source !== 'string' || !FIRE_FILES_CHANNELS.includes(source as FireFilesChannel) ||
    medium !== 'organic_social' || campaign !== FIRE_FILES_CAMPAIGN || typeof content !== 'string' ||
    content.length !== 4 || !/^ep(0[1-9]|1[0-4])$/.test(content)) return null;
  return {channel:source as FireFilesChannel, episode:Number(content.slice(2))};
}
export function fireFilesLink(channel: FireFilesChannel, episode: number) {
  if (!FIRE_FILES_CHANNELS.includes(channel) || !Number.isInteger(episode) || episode < 1 || episode > 14) throw new Error('Invalid Fire Files tag');
  const query = new URLSearchParams({utm_source:channel,utm_medium:'organic_social',utm_campaign:FIRE_FILES_CAMPAIGN,utm_content:`ep${String(episode).padStart(2,'0')}`});
  return 'https://xtra-cash.com/fire-files?' + query.toString();
}
