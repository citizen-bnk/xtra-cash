import WalletSend from './wallet-send';

export default async function WalletSendPage({ searchParams }: { searchParams: Promise<{ recipient?: string }> }) {
  const { recipient = '' } = await searchParams;
  return <WalletSend initialRecipient={recipient} />;
}
