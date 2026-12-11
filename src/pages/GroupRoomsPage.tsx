import React from 'react';
import { Navigate } from 'react-router-dom';
import { useRedcover } from '../contexts/RedcoverContext';
import { GroupRoomsView } from '../components/groups/GroupRoomsView';

export const GroupRoomsPage: React.FC = () => {
  const { currentUser, users, books, friendships, acceptedFriends, updateFriendshipStatus, sendFriendRequest, blockUser, removeFriendship, submitReport, isAdmin, addToast } = useRedcover();
  if (!currentUser) return <Navigate to="/auth" replace state={{ signInRequired: true }} />;
  return <GroupRoomsView currentUser={currentUser} users={users} books={books} friendships={friendships} acceptedFriends={acceptedFriends} updateFriendshipStatus={updateFriendshipStatus} sendFriendRequest={sendFriendRequest} blockUser={blockUser} removeFriendship={removeFriendship} submitReport={submitReport} isPlatformAdmin={isAdmin} addToast={addToast} />;
};
