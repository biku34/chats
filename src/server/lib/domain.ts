import { companyDomain } from '@/shared';
import { User } from '../models';

/** Matches addresses on exactly this domain. */
export const onDomain = (domain: string) => new RegExp(`@${domain.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);

/** The company domain of a signed-in user, or null for shared mail providers. */
export async function domainOf(userId: unknown) {
  const user = await User.findById(userId, { email: 1 });
  return user ? companyDomain(user.email) : null;
}
