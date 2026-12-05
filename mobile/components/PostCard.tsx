import { shareMoment } from "../lib/links";
import { MomentEditor } from "./MomentEditor";
import type { MentionPerson } from "../../packages/shared/src/presentation/social";
// mobile/components/PostCard.tsx
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Alert, type AlertButton, Image, Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { ProductText as Text } from "./foundation/AppText";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";

import { DiscoverFromMoment } from "./DiscoverFromMoment";
import Avatar from "./Avatar";
import { supabase } from "../lib/supabase";
import ReportContentButton from "./safety/ReportContentButton";
import { userFacingError } from "../lib/userFacingError";
import {
  formatMomentTime,
  momentHasRenderableImage,
  momentPersonalCaption,
  momentMediaAspectRatio,
  momentTagPreview,
  presentMomentTags,
} from "../lib/moment-presentation";
import { backyrdTheme as theme } from "../theme/backyrd";

export type SocialFeedPost = {
  post_id: string;
  user_id: string;
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
  spot_id: string | null;
  spot_name: string | null;
  spot_city: string | null;
  category_name: string | null;
  caption: string | null;
  visibility: string | null;
  mood_tags: string[] | null;
  mentions?: MentionPerson[];
  occasion_tags: string[] | null;
  source_type?: string | null;
  review_id?: string | null;
  source_context?: Record<string, any> | null;
  media: {
    id?: string;
    storage_path?: string | null;
    public_url?: string | null;
    access_status?: "AVAILABLE" | "UNAVAILABLE";
    media_type?: string | null;
    width?: number | null;
    height?: number | null;
    sort_order?: number | null;
  }[] | null;
  like_count: number;
  comment_count: number;
  save_count: number;
  viewer_has_liked: boolean;
  viewer_has_saved: boolean;
  viewer_follows_author: boolean;
  created_at: string;
};

type Props = {
  presentation?: "social" | "experience" | "immersive";
  viewportHeight?: number;
  overlayInsets?: { top: number; bottom: number };
  post: SocialFeedPost;
  currentUserId?: string | null;
  onToggleReaction: (
    postId: string,
    reactionType: "like" | "save",
    active: boolean,
  ) => Promise<void>;
  onOpenSpot: (post: SocialFeedPost) => void;
  onOpenComments: (post: SocialFeedPost) => void;
  onShare?: (post: SocialFeedPost) => void | Promise<void>;
  onFollowChanged?: (userId: string, following: boolean) => void;
  /** Profile headers already own the relationship action. */
  showFollowAction?: boolean;
  onChanged?: () => void;
};

function mediaUrls(post: SocialFeedPost) {
  return Array.isArray(post.media)
    ? post.media
        .map((item) => item.access_status === "UNAVAILABLE" ? null : item.public_url || item.storage_path || null)
        .filter((value): value is string => Boolean(value))
    : [];
}

function isReviewMoment(post: SocialFeedPost) {
  return (
    post.source_type === "review" ||
    post.source_type === "decision_review" ||
    Boolean(post.review_id)
  );
}

export default function SocialPostCard({
  post,
  presentation = "social",
  viewportHeight,
  overlayInsets,
  currentUserId = null,
  onToggleReaction,
  onOpenSpot,
  onOpenComments,
  onShare,
  onFollowChanged,
  showFollowAction = true,
  onChanged,
}: Props) {
  const router = useRouter();
  const experience = presentation === "experience";
  const immersive = presentation === "immersive";
  const { width, height: windowHeight, fontScale } = useWindowDimensions();
  const [measuredMediaWidth, setMeasuredMediaWidth] = useState<number | null>(null);
  const mediaWidth = measuredMediaWidth ?? (immersive ? width : width - 2 * theme.layout.pageGutter);
  const [failedImages, setFailedImages] = useState<ReadonlySet<string>>(() => new Set());
  const [imageIndex, setImageIndex] = useState(0);
  const [captionExpanded, setCaptionExpanded] = useState(false);
  useEffect(() => { setImageIndex(0); }, [post.post_id, mediaWidth]);
  const [editing, setEditing] = useState(false);
  const [liked, setLiked] = useState(Boolean(post.viewer_has_liked));
  const [saved, setSaved] = useState(Boolean(post.viewer_has_saved));
  const [following, setFollowing] = useState(
    Boolean(post.viewer_follows_author),
  );
  const [likeCount, setLikeCount] = useState(post.like_count ?? 0);
  const [commentCount, setCommentCount] = useState(post.comment_count ?? 0);
  const [busyReaction, setBusyReaction] = useState<"like" | "save" | null>(
    null,
  );
  const [busyFollow, setBusyFollow] = useState(false);
  const [mediaFailed, setMediaFailed] = useState(false);

  useEffect(() => {
    setLiked(Boolean(post.viewer_has_liked));
    setSaved(Boolean(post.viewer_has_saved));
    setFollowing(Boolean(post.viewer_follows_author));
    setLikeCount(post.like_count ?? 0);
    setCommentCount(post.comment_count ?? 0);
  }, [
    post.post_id,
    post.viewer_has_liked,
    post.viewer_has_saved,
    post.viewer_follows_author,
    post.like_count,
    post.comment_count,
  ]);

  const displayName =
    post.display_name?.trim() || post.username?.trim() || "Mitglied";
  const handle = post.username?.trim() ? `@${post.username.trim()}` : null;
  const images = useMemo(() => mediaUrls(post), [post]);
  const mediaIdentity = JSON.stringify(images);
  const imageUrl = images[0] ?? null;
  const experienceImages = images.filter(url => !failedImages.has(url));
  useEffect(() => { setFailedImages(new Set()); setImageIndex(0); }, [post.post_id, mediaIdentity]);
  const primaryMedia = post.media?.find(
    (item) => item.access_status !== "UNAVAILABLE" && (item.public_url || item.storage_path),
  );
  useEffect(() => setMediaFailed(false), [post.post_id, imageUrl]);
  const tags = useMemo(
    () => presentMomentTags(post.mood_tags, post.occasion_tags),
    [post.mood_tags, post.occasion_tags],
  );
  const tagPreview = useMemo(() => momentTagPreview(tags), [tags]);
  const mediaAspectRatio = momentMediaAspectRatio(
    primaryMedia?.width,
    primaryMedia?.height,
  );
  const hasImage = experience || immersive ? experienceImages.length > 0 : momentHasRenderableImage(imageUrl, mediaFailed);
  const personalCaption = experience || immersive ? momentPersonalCaption(post.caption, tags) : post.caption;
  const reactionInFlight = useRef(false);
  const ownPost = Boolean(currentUserId && post.user_id === currentUserId);
  const reviewMoment = isReviewMoment(post);

  const openUser = () => {
    if (post.user_id) router.push(`/user/${post.user_id}` as any);
  };

  const toggleLike = async () => {
    if (reactionInFlight.current) return;
    reactionInFlight.current = true;
    const next = !liked;
    setBusyReaction("like");
    setLiked(next);
    setLikeCount((value) => Math.max(0, value + (next ? 1 : -1)));

    try {
      await onToggleReaction(post.post_id, "like", next);
    } catch (error: any) {
      setLiked(!next);
      setLikeCount((value) => Math.max(0, value + (next ? -1 : 1)));
      Alert.alert("Reaktion fehlgeschlagen", userFacingError(error));
    } finally {
      reactionInFlight.current = false;
      setBusyReaction(null);
    }
  };

  const toggleSave = async () => {
    if (reactionInFlight.current) return;
    reactionInFlight.current = true;
    const next = !saved;
    setBusyReaction("save");
    setSaved(next);

    try {
      await onToggleReaction(post.post_id, "save", next);
    } catch (error: any) {
      setSaved(!next);
      Alert.alert("Speichern fehlgeschlagen", userFacingError(error));
    } finally {
      reactionInFlight.current = false;
      setBusyReaction(null);
    }
  };

  const toggleFollow = async () => {
    if (busyFollow || ownPost || !post.user_id) return;
    const next = !following;
    setBusyFollow(true);
    setFollowing(next);

    try {
      const { error } = await supabase.rpc(
        next ? "follow_user_v2" : "unfollow_user_v2",
        { p_user_id: post.user_id },
      );
      if (error) throw error;
      onFollowChanged?.(post.user_id, next);
    } catch (error: any) {
      setFollowing(!next);
      Alert.alert("Folgen fehlgeschlagen", userFacingError(error));
    } finally {
      setBusyFollow(false);
    }
  };

  const sharePost = async () => {
    if (onShare) {
      await onShare(post);
      return;
    }

    await shareMoment(post.post_id, post.spot_name);
  };

  const openOwnPostMenu = () => {
    const options: AlertButton[] = [
      { text: "Bearbeiten oder entfernen", onPress: () => setEditing(true) },
      {
        text: "Moment teilen",
        onPress: () => void sharePost(),
      },
      {
        text: "Kommentare öffnen",
        onPress: () => onOpenComments(post),
      },
    ];

    if (post.spot_id) {
      options.push({
        text: "Ort ansehen",
        onPress: () => onOpenSpot(post),
      });
    }

    options.push({
      text: "Abbrechen",
      style: "cancel",
    });

    Alert.alert("Moment", "Was möchtest du tun?", options);
  };

  if (immersive) {
    const pageHeight = viewportHeight ?? windowHeight;
    const bottom = overlayInsets?.bottom ?? theme.control.tabBar + 24;
    const top = overlayInsets?.top ?? 80;
    const time = Number.isFinite(Date.parse(post.created_at)) ? formatMomentTime(post.created_at) : null;
    return <View style={[styles.immersivePage, { height: pageHeight }]} onLayout={event => {
      const nextWidth = event.nativeEvent.layout.width;
      if (nextWidth > 0 && (measuredMediaWidth === null || Math.abs(nextWidth - measuredMediaWidth) > 0.5)) setMeasuredMediaWidth(nextWidth);
    }}>
      <MomentEditor postId={editing ? post.post_id : null} onClose={() => setEditing(false)} onChanged={() => onChanged?.()} />
      {hasImage ? <ScrollView key={`${mediaWidth}:${mediaIdentity}`} horizontal pagingEnabled directionalLockEnabled nestedScrollEnabled showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={event => setImageIndex(Math.max(0, Math.min(experienceImages.length - 1, Math.round(event.nativeEvent.contentOffset.x / mediaWidth))))}>
        {experienceImages.map((url, index) => <Image key={url} source={{ uri: url }} resizeMode="cover" style={{ width: mediaWidth, height: pageHeight }}
          onError={() => setFailedImages(previous => new Set(previous).add(url))} accessibilityLabel={`Foto ${index + 1} von ${experienceImages.length}, Moment von ${displayName}`} />)}
      </ScrollView> : <LinearGradient colors={["#402336", "#1C1725", "#0B0B10"]} style={StyleSheet.absoluteFill} />}
      <LinearGradient pointerEvents="none" colors={["rgba(0,0,0,0.6)", "transparent", "rgba(0,0,0,0.35)", "rgba(0,0,0,0.94)"]} locations={[0, 0.26, 0.48, 1]} style={StyleSheet.absoluteFill} />
      {!hasImage ? <View style={[styles.immersiveText, { top: top + 60, bottom: bottom + 170 }]}>
        <Text style={styles.immersiveEyebrow}>{post.spot_name ? `Ein Moment bei ${post.spot_name}` : "Ein persönlicher Moment"}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Vollständigen Momenttext anzeigen" onPress={() => setCaptionExpanded(true)}>
          <Text numberOfLines={fontScale > 1.3 ? 4 : 7} style={styles.immersiveQuote}>{personalCaption || tags.join(" · ") || "Für diesen Moment ist gerade kein Inhalt verfügbar."}</Text>
        </Pressable>
        {images.length > 0 ? <Pressable accessibilityRole="button" accessibilityLabel="Fotos erneut laden" onPress={() => setFailedImages(new Set())} style={styles.immersiveRetry}><Text style={styles.immersiveSecondary}>Fotos gerade nicht verfügbar.</Text><Text style={styles.immersiveWhite}>Fotos erneut laden</Text></Pressable> : null}
      </View> : null}
      {hasImage && experienceImages.length > 1 ? <View pointerEvents="none" style={[styles.immersiveCounter, { top }]}><Text style={styles.immersiveWhite}>{Math.min(imageIndex + 1, experienceImages.length)} / {experienceImages.length}</Text></View> : null}
      <View style={[styles.immersiveOptions, { top: top - 8 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Momentdetails anzeigen" onPress={() => setCaptionExpanded(true)} style={styles.immersiveAction}><Ionicons name="information-circle-outline" size={25} color="#FFFFFF" /></Pressable>
        {!ownPost ? <ReportContentButton entityType="social_post" entityId={post.post_id} contentType="moment" actorUserId={post.user_id} spotId={post.spot_id} textContent={post.caption} imageUrls={images} locale="de-CH" sourceSurface="social_post_card" sourceContext={{ screen: "social_feed", post_id: post.post_id, review_id: post.review_id ?? null, source_type: post.source_type ?? null }} /> : <Pressable accessibilityRole="button" accessibilityLabel="Moment Optionen öffnen" onPress={openOwnPostMenu} style={styles.immersiveAction}><Ionicons name="ellipsis-horizontal" size={26} color="#FFFFFF" /></Pressable>}
      </View>
      <View style={[styles.immersiveCopy, { bottom }]}>
        {post.spot_name ? <Pressable accessibilityRole="button" accessibilityLabel={`${post.spot_name} ansehen`} onPress={() => onOpenSpot(post)} style={styles.immersivePlace}>
          <Ionicons name="location-outline" size={20} color="#FFFFFF" /><View style={{ flex: 1 }}><Text numberOfLines={2} style={styles.immersivePlaceName}>{post.spot_name}</Text>{[post.category_name, post.spot_city].filter(Boolean).length ? <Text numberOfLines={1} style={styles.immersiveSecondary}>{[post.category_name, post.spot_city].filter(Boolean).join(" · ")}</Text> : null}</View><Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
        </Pressable> : null}
        <View style={styles.immersiveAuthorRow}>
          <Pressable accessibilityRole="button" accessibilityLabel={`Profil von ${displayName} öffnen`} onPress={openUser} style={styles.immersiveAuthor}>
            <Avatar uri={post.avatar_url ?? undefined} name={displayName} size={28} /><View style={{ flex: 1 }}><Text style={styles.immersiveWhite} numberOfLines={1}>{displayName}</Text>{time ? <Text style={styles.immersiveSecondary}>{time}</Text> : null}</View>
          </Pressable>
          {!ownPost && showFollowAction ? <Pressable accessibilityRole="button" accessibilityLabel={following ? `${displayName} nicht mehr folgen` : `${displayName} folgen`} accessibilityState={{ selected: following, busy: busyFollow }} disabled={busyFollow} onPress={toggleFollow} style={styles.immersiveFollow}><Text style={styles.immersiveWhite}>{following ? "Gefolgt" : "Folgen"}</Text></Pressable> : null}
        </View>
        {hasImage && personalCaption ? <Pressable accessibilityRole="button" accessibilityLabel="Vollständigen Momenttext anzeigen" onPress={() => setCaptionExpanded(true)} style={{ paddingVertical: 4 }}><Text numberOfLines={fontScale > 1.3 ? 2 : 3} style={styles.immersiveCaption}>{personalCaption}</Text>{personalCaption.length > 120 ? <Text style={styles.immersiveSecondary}>Mehr lesen</Text> : null}</Pressable> : null}
        {tags.length && (hasImage || personalCaption) ? <Text numberOfLines={fontScale > 1.3 ? 1 : 2} style={styles.immersiveMoods}>{tags.join(" · ")}</Text> : null}
        {post.mentions?.length ? <Pressable accessibilityRole="button" accessibilityLabel="Markierte Personen ansehen" onPress={() => setCaptionExpanded(true)} style={{ minHeight: 44, justifyContent: "center" }}><Text style={styles.immersiveSecondary}>Mit {post.mentions.map(person => person.display_name).join(", ")}</Text></Pressable> : null}
      </View>
      <View style={[styles.immersiveActions, { bottom }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={liked ? "Gefällt mir entfernen" : "Gefällt mir"} accessibilityState={{ selected: liked, busy: busyReaction === "like" }} onPress={toggleLike} style={styles.immersiveAction}><Ionicons name={liked ? "heart" : "heart-outline"} size={28} color={liked ? "#FF438E" : "#FFFFFF"} />{likeCount > 0 ? <Text style={styles.immersiveCount}>{likeCount}</Text> : null}</Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Kommentare öffnen" onPress={() => onOpenComments(post)} style={styles.immersiveAction}><Ionicons name="chatbubble-outline" size={27} color="#FFFFFF" />{commentCount > 0 ? <Text style={styles.immersiveCount}>{commentCount}</Text> : null}</Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Moment teilen" onPress={sharePost} style={styles.immersiveAction}><Ionicons name="paper-plane-outline" size={26} color="#FFFFFF" /></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={saved ? "Aus Gespeichert entfernen" : "Moment speichern"} accessibilityState={{ selected: saved, busy: busyReaction === "save" }} onPress={toggleSave} style={styles.immersiveAction}><Ionicons name={saved ? "bookmark" : "bookmark-outline"} size={27} color={saved ? "#FF438E" : "#FFFFFF"} /></Pressable>
      </View>
      <Modal visible={captionExpanded} transparent animationType="fade" onRequestClose={() => setCaptionExpanded(false)}>
        <View style={styles.immersiveDetailBackdrop}><View style={[styles.immersiveDetail, { maxHeight: pageHeight * 0.8, paddingBottom: 24 }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Momenttext schliessen" onPress={() => setCaptionExpanded(false)} style={styles.immersiveClose}><Ionicons name="close" size={25} color="#FFFFFF" /></Pressable>
          <ScrollView><Text style={styles.immersivePlaceName}>{post.spot_name ?? "Moment"}</Text><Text style={[styles.immersiveSecondary, { marginVertical: 12 }]}>{[displayName, time].filter(Boolean).join(" · ")}</Text>{personalCaption ? <Text style={styles.immersiveCaption}>{personalCaption}</Text> : null}{tags.length ? <Text style={[styles.immersiveMoods, { marginTop: 16 }]}>{tags.join(" · ")}</Text> : null}{post.mentions?.map(person => <Pressable key={person.user_id} accessibilityRole="link" accessibilityLabel={`Profil von ${person.display_name}`} onPress={() => { setCaptionExpanded(false); router.push(`/user/${person.user_id}`); }} style={{ minHeight: 44, justifyContent: "center" }}><Text style={styles.immersiveWhite}>Mit {person.display_name}</Text></Pressable>)}{post.spot_id ? <View style={{ backgroundColor: theme.color.surface, borderRadius: 16, paddingHorizontal: 12, marginTop: 16 }}><DiscoverFromMoment moods={presentMomentTags(post.mood_tags)} city={post.spot_city} category={post.category_name} onNavigate={() => setCaptionExpanded(false)} /></View> : null}</ScrollView>
        </View></View>
      </Modal>
    </View>;
  }

  const authorHeader = (
      <View style={[styles.header, experience && styles.experienceHeader, experience && fontScale > 1.3 && styles.largeHeader]}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Profil von ${displayName} öffnen`} style={[styles.author, experience && styles.experienceAuthor]} onPress={openUser}>
          <View style={!experience ? styles.avatarRing : undefined}>
            <Avatar
              uri={post.avatar_url ?? undefined}
              name={displayName}
              size={experience ? 28 : 43}
            />
          </View>

          <View style={styles.authorCopy}>
            <View style={styles.nameRow}>
              <Text style={[styles.authorName, experience && styles.quietAuthor]} numberOfLines={1}>
                {displayName}
              </Text>
              {reviewMoment && !experience ? (
                <Ionicons
                  name="checkmark-circle"
                  size={15}
                  color="#F24D86"
                />
              ) : null}
            </View>

            {experience && Number.isFinite(Date.parse(post.created_at)) ? <Text style={styles.authorMeta}>{formatMomentTime(post.created_at)}</Text> : null}
            {!experience && handle ? (
              <Text style={styles.authorMeta} numberOfLines={1}>
                {handle}
              </Text>
            ) : null}
          </View>
        </Pressable>

        <View style={styles.headerActions}>
          {!ownPost && showFollowAction ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={following ? `${displayName} nicht mehr folgen` : `${displayName} folgen`}
              accessibilityState={{ selected: following, busy: busyFollow }}
              style={[
                styles.followButton,
                experience && styles.quietFollow,
                following && styles.followButtonActive,
              ]}
              hitSlop={6}
              onPress={toggleFollow}
              disabled={busyFollow}
            >
              <Text
                style={[
                  styles.followText,
                  following && styles.followTextActive,
                ]}
              >
                {following ? "Gefolgt" : "Folgen"}
              </Text>
            </Pressable>
          ) : null}

          {!ownPost ? (
            <ReportContentButton
              entityType="social_post"
              entityId={post.post_id}
              contentType="moment"
              actorUserId={post.user_id}
              spotId={post.spot_id}
              textContent={post.caption}
              imageUrls={images}
              locale="de-CH"
              sourceSurface="social_post_card"
              sourceContext={{
                screen: "social_feed",
                post_id: post.post_id,
                review_id: post.review_id ?? null,
                source_type: post.source_type ?? null,
              }}
            />
          ) : (
            <Pressable
              style={styles.moreButton}
              onPress={openOwnPostMenu}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Moment Optionen öffnen"
            >
              <Ionicons
                name="ellipsis-horizontal"
                size={22}
                color={theme.color.textSecondary}
              />
            </Pressable>
          )}
        </View>
      </View>
  );
  const socialActions = (
      <View style={[styles.actionBar, experience && styles.experienceActions]}>
        <View style={styles.leftActions}>
          <Pressable accessibilityRole="button" accessibilityLabel={liked ? "Gefällt mir entfernen" : "Gefällt mir"} accessibilityState={{ selected: liked, busy: busyReaction === "like" }} style={styles.action} onPress={toggleLike}>
            <Ionicons
              name={liked ? "heart" : "heart-outline"}
              size={23}
              color={liked ? theme.color.pink : theme.color.textPrimary}
            />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Kommentare öffnen"
            style={styles.action}
            onPress={() => onOpenComments(post)}
          >
            <Ionicons
              name="chatbubble-outline"
              size={22}
              color={theme.color.textPrimary}
            />
          </Pressable>

          <Pressable accessibilityRole="button" accessibilityLabel="Moment teilen" style={styles.action} onPress={sharePost}>
            <Ionicons
              name="paper-plane-outline"
              size={22}
              color={theme.color.textPrimary}
            />
          </Pressable>
        </View>

        <Pressable accessibilityRole="button" accessibilityLabel={saved ? "Aus Gespeichert entfernen" : "Moment speichern"} accessibilityState={{ selected: saved, busy: busyReaction === "save" }} style={styles.action} onPress={toggleSave}>
          <Ionicons
            name={saved ? "bookmark" : "bookmark-outline"}
            size={22}
            color={theme.color.textPrimary}
          />
        </Pressable>
      </View>
  );

  return (
    <View style={[styles.post, experience && styles.experiencePost]} onLayout={experience ? event => {
      const nextWidth = event.nativeEvent.layout.width;
      if (nextWidth > 0 && (measuredMediaWidth === null || Math.abs(nextWidth - measuredMediaWidth) > 0.5)) setMeasuredMediaWidth(nextWidth);
    } : undefined}>
      <MomentEditor postId={editing ? post.post_id : null} onClose={() => setEditing(false)} onChanged={() => { onChanged?.(); }} />
      {!experience ? authorHeader : null}

      {hasImage ? (
        experience ? (
        <View style={[styles.media, { aspectRatio: mediaAspectRatio }]}>
          <ScrollView key={`${mediaWidth}:${mediaIdentity}`} horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={event => setImageIndex(Math.max(0, Math.min(experienceImages.length - 1, Math.round(event.nativeEvent.contentOffset.x / mediaWidth))))}>
            {experienceImages.map((url, index) => <Pressable key={url} accessibilityRole="button" accessibilityLabel={`Foto ${index + 1} von ${experienceImages.length}, ${post.spot_name ?? displayName}. Ort ansehen`} onPress={() => (post.spot_id ? onOpenSpot(post) : openUser())} style={{ width: mediaWidth, height: mediaWidth / mediaAspectRatio }}>
              <Image source={{ uri: url }} style={styles.mediaImage} resizeMode="cover" onError={() => setFailedImages(previous => new Set(previous).add(url))} accessibilityLabel={`Moment von ${displayName}`} />
            </Pressable>)}
          </ScrollView>
          {experienceImages.length > 1 ? <View pointerEvents="none" style={styles.mediaCount}><Text style={styles.mediaCountText}>{Math.min(imageIndex + 1, experienceImages.length)} / {experienceImages.length}</Text></View> : null}
        </View>
        ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Moment von ${displayName}`}
          style={[styles.media, { aspectRatio: mediaAspectRatio }]}
          onPress={() => (post.spot_id ? onOpenSpot(post) : openUser())}
          onLongPress={toggleLike}
        >
          <Image
            source={{ uri: imageUrl }}
            style={styles.mediaImage}
            resizeMode="cover"
            onError={() => setMediaFailed(true)}
            accessibilityLabel={`Moment von ${displayName}`}
          />
          {images.length > 1 ? (
            <View style={styles.mediaCount}>
              <Ionicons name="copy-outline" size={14} color={theme.color.textPrimary} />
              <Text style={styles.mediaCountText}>{images.length}</Text>
            </View>
          ) : null}
        </Pressable>
        )
      ) : null}

      {!experience && hasImage && images.length > 1 ? (
        <View style={styles.dots}>
          {images.map((_, index) => (
            <View
              key={`${post.post_id}-dot-${index}`}
              style={[styles.dot, index === 0 && styles.dotActive]}
            />
          ))}
        </View>
      ) : null}

      {!hasImage ? (
        <View style={[styles.textMoment, experience && styles.experienceTextMoment]}>
          <View style={styles.textMomentAccent} />
          <Ionicons
            name="sparkles-outline"
            size={18}
            color={theme.color.pink}
          />
          {personalCaption ? (
            <Text style={[styles.captionWithoutImage, experience && styles.experienceQuote]}>{personalCaption}</Text>
          ) : tagPreview.visible.length === 0 ? (
            <Text style={styles.captionWithoutImage}>{post.spot_name ? `Ein Moment bei ${post.spot_name}` : "Für diesen Moment ist gerade kein Inhalt verfügbar."}</Text>
          ) : null}

          {experience && tags.length ? <Text style={styles.experienceMoods}>{tags.join(" · ")}</Text> : null}
          {!experience && tagPreview.visible.length > 0 ? (
            <View style={styles.tags}>
              {tagPreview.visible.map((tag, index) => (
                <View key={`${post.post_id}-${tag}-${index}`} style={styles.tag}>
                  <Text style={styles.tagText}>{tag}</Text>
                </View>
              ))}
              {tagPreview.hiddenCount > 0 ? (
                <View style={styles.tagMore}>
                  <Text style={styles.tagMoreText}>+{tagPreview.hiddenCount}</Text>
                </View>
              ) : null}
            </View>
          ) : null}
          {experience && images.length > 0 && experienceImages.length === 0 ? <Pressable accessibilityRole="button" accessibilityLabel="Fotos erneut laden" onPress={() => setFailedImages(new Set())} style={{ minHeight: 44, justifyContent: "center" }}><Text style={styles.authorMeta}>Fotos gerade nicht verfügbar.</Text><Text style={styles.spotLink}>Fotos erneut laden</Text></Pressable> : null}
        </View>
      ) : null}

      {!experience ? socialActions : null}

      <View style={[styles.metaBlock, experience && styles.experienceDetails]}>
        {!experience && likeCount > 0 ? (
          <Text style={styles.engagement}>
            {likeCount} {likeCount === 1 ? "Gefällt mir" : "Gefällt mir"}
          </Text>
        ) : null}

        {post.mentions?.length ? <View style={styles.tags}>{post.mentions.map(p => <Pressable key={p.user_id} accessibilityRole="link" accessibilityLabel={`Profil von ${p.display_name}`} onPress={() => router.push(`/user/${p.user_id}`)} style={{ minHeight: 44, justifyContent: "center" }}><Text style={{ color: theme.color.pink }}>Mit {p.display_name}</Text></Pressable>)}</View> : null}

        {hasImage && personalCaption ? (
          <Text style={[styles.caption, experience && styles.experienceCaption]}>
            {!experience ? <Text style={styles.captionAuthor}>{displayName} </Text> : null}
            {personalCaption}
          </Text>
        ) : null}

        {experience && hasImage && tags.length ? <Text style={styles.experienceMoods}>{tags.join(" · ")}</Text> : null}
        {!experience && hasImage && tagPreview.visible.length > 0 ? (
          <View style={styles.tags}>
            {tagPreview.visible.map((tag, index) => (
              <View key={`${post.post_id}-${tag}-${index}`} style={styles.tag}>
                <Text style={styles.tagText}>{tag}</Text>
              </View>
            ))}
            {tagPreview.hiddenCount > 0 ? (
              <View style={styles.tagMore}>
                <Text style={styles.tagMoreText}>+{tagPreview.hiddenCount}</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {post.spot_name ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${post.spot_name} ansehen`}
            style={[styles.spotRow, experience && styles.experienceSpot]}
            onPress={() => onOpenSpot(post)}
          >
            <Ionicons name="location-outline" size={16} color={theme.color.pink} />
            <View style={styles.spotCopy}>
              <Text style={[styles.spotName, experience && styles.experienceSpotName]}>
                {post.spot_name}
              </Text>
              {[post.category_name, post.spot_city].filter(Boolean).length > 0 ? (
                <Text style={styles.spotMeta}>
                  {[post.category_name, post.spot_city].filter(Boolean).join(" · ")}
                </Text>
              ) : null}
            </View>
            <Text style={styles.spotLink}>{experience ? "Ort entdecken →" : "Ansehen"}</Text>
          </Pressable>
        ) : null}

        {post.spot_id ? <DiscoverFromMoment compact={experience} moods={presentMomentTags(post.mood_tags)} city={post.spot_city} category={post.category_name} /> : null}

        {commentCount > 0 ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`Alle ${commentCount} Kommentare öffnen`} onPress={() => onOpenComments(post)}>
            <Text style={styles.commentsLink}>
              Alle {commentCount} Kommentare ansehen
            </Text>
          </Pressable>
        ) : null}

        {!experience ? <Text style={styles.timestamp}>{formatMomentTime(post.created_at)}</Text> : null}
      </View>
      {experience ? authorHeader : null}
      {experience ? socialActions : null}
      {experience && likeCount > 0 ? <Text style={styles.quietEngagement}>{likeCount} Gefällt mir</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  immersivePage: { width: "100%", backgroundColor: "#0B0B10", overflow: "hidden" },
  immersiveText: { position: "absolute", left: 26, right: 80, justifyContent: "center", gap: 18 },
  immersiveEyebrow: { color: "#FF87B1", fontSize: 14, lineHeight: 22 },
  immersiveQuote: { color: "#FFFFFF", fontFamily: theme.type.bodyMedium, fontSize: 26, lineHeight: 38 },
  immersiveRetry: { minHeight: 44, paddingVertical: 8, gap: 4 },
  immersiveCounter: { position: "absolute", left: 22, backgroundColor: "rgba(0,0,0,0.4)", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 20 },
  immersiveOptions: { position: "absolute", right: 14, flexDirection: "row", alignItems: "center" },
  immersiveCopy: { position: "absolute", left: 22, right: 82, gap: 8 },
  immersivePlace: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48, paddingVertical: 8 },
  immersivePlaceName: { color: "#FFFFFF", fontFamily: theme.type.bodyBold, fontSize: 21, lineHeight: 28 },
  immersiveWhite: { color: "#FFFFFF", fontSize: 13, lineHeight: 20 },
  immersiveSecondary: { color: "#D8D8DD", fontSize: 12, lineHeight: 19 },
  immersiveAuthorRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  immersiveAuthor: { flex: 1, minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8 },
  immersiveFollow: { minHeight: 44, justifyContent: "center", paddingHorizontal: 8 },
  immersiveCaption: { color: "#FFFFFF", fontSize: 15, lineHeight: 23 },
  immersiveMoods: { color: "#FF87B1", fontFamily: theme.type.bodyMedium, fontSize: 13, lineHeight: 21 },
  immersiveActions: { position: "absolute", right: 10, gap: 8 },
  immersiveAction: { width: 52, minHeight: 48, alignItems: "center", justifyContent: "center", gap: 3 },
  immersiveCount: { color: "#FFFFFF", fontSize: 11, lineHeight: 16 },
  immersiveDetailBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "center", padding: 20 },
  immersiveDetail: { backgroundColor: "#17171C", borderRadius: 24, padding: 22 },
  immersiveClose: { minHeight: 44, minWidth: 44, alignSelf: "flex-end", alignItems: "center", justifyContent: "center" },
  experiencePost: { marginHorizontal: theme.layout.pageGutter, marginBottom: 32, paddingBottom: 12, borderRadius: theme.radius.xl, overflow: "hidden", borderBottomWidth: 0, backgroundColor: theme.color.surface },
  experienceHeader: { paddingTop: 16, paddingHorizontal: 18, minHeight: 64, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.color.border, marginTop: 12 },
  largeHeader: { flexDirection: "column", alignItems: "stretch", gap: 8 },
  experienceAuthor: { minHeight: 44 },
  quietAuthor: { fontSize: 13, lineHeight: 20, color: theme.color.textSecondary },
  quietFollow: { borderColor: theme.color.border, backgroundColor: "transparent", minHeight: 44 },
  experienceActions: { paddingHorizontal: 12 },
  experienceDetails: { paddingHorizontal: 18, paddingTop: 14 },
  experienceTextMoment: { marginHorizontal: 0, padding: 22, borderWidth: 0, borderRadius: 0, backgroundColor: "transparent" },
  experienceQuote: { fontSize: 22, lineHeight: 33, fontFamily: theme.type.body },
  experienceCaption: { fontSize: 17, lineHeight: 27, marginTop: 0 },
  experienceMoods: { color: theme.color.pink, fontFamily: theme.type.bodyMedium, fontSize: 14, lineHeight: 23, marginTop: 12 },
  experienceSpot: { marginTop: 18, paddingVertical: 16, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.color.border, minHeight: 64, flexWrap: "wrap" },
  experienceSpotName: { fontSize: 18, lineHeight: 25 },
  quietEngagement: { paddingHorizontal: 22, color: theme.color.textSecondary, fontSize: 12, lineHeight: 18 },
  post: {
    marginBottom: theme.spacing.sm,
    paddingBottom: theme.spacing.md,
    backgroundColor: theme.color.background,
    borderBottomWidth: 1,
    borderBottomColor: theme.color.border,
  },
  header: {
    minHeight: 68,
    paddingHorizontal: theme.spacing.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  author: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  avatarRing: {
    width: 45,
    height: 45,
    borderRadius: 23,
    padding: 1,
    backgroundColor: "rgba(255,79,145,0.48)",
    alignItems: "center",
    justifyContent: "center",
  },
  authorCopy: { flex: 1, minWidth: 0 },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  authorName: {
    flexShrink: 1,
    color: theme.color.textPrimary,
    fontFamily: theme.type.bodyBold,
    fontSize: 16,
  },
  authorMeta: {
    marginTop: 3,
    color: theme.color.textSecondary,
    fontFamily: theme.type.body,
    fontSize: 13,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  moreButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  followButton: {
    minWidth: 66,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: theme.radius.pill,
    backgroundColor: "rgba(255,79,145,0.10)",
    borderWidth: 1,
    borderColor: "rgba(255,79,145,0.56)",
    alignItems: "center",
    justifyContent: "center",
  },
  followButtonActive: {
    backgroundColor: "rgba(246,240,232,0.06)",
    borderColor: theme.color.border,
  },
  followText: {
    color: theme.color.pink,
    fontFamily: theme.type.bodyBold,
    fontSize: 13,
  },
  followTextActive: { color: theme.color.textSecondary },
  media: {
    width: "100%",
    backgroundColor: theme.color.surfaceElevated,
    overflow: "hidden",
  },
  mediaImage: {
    width: "100%",
    height: "100%",
  },
  mediaCount: {
    position: "absolute",
    top: 14,
    right: 14,
    minWidth: 42,
    height: 31,
    paddingHorizontal: 10,
    borderRadius: 16,
    backgroundColor: "rgba(0,0,0,0.62)",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  mediaCountText: {
    color: "#FFFFFF",
    fontFamily: theme.type.bodyBold,
    fontSize: 12,
  },
  dots: {
    height: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: "#55555D",
  },
  dotActive: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: "#F24D86",
  },
  actionBar: {
    minHeight: 50,
    paddingHorizontal: theme.spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  leftActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  action: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  metaBlock: {
    paddingHorizontal: theme.spacing.md,
  },
  engagement: {
    color: theme.color.textPrimary,
    fontFamily: theme.type.bodyBold,
    fontSize: 13,
    marginBottom: 4,
  },
  caption: {
    marginTop: 5,
    color: theme.color.textPrimary,
    fontFamily: theme.type.body,
    fontSize: 15,
    lineHeight: 22,
  },
  captionAuthor: {
    fontFamily: theme.type.bodyBold,
  },
  textMoment: {
    position: "relative",
    marginHorizontal: theme.spacing.md,
    padding: theme.spacing.lg,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.surface,
    borderWidth: 1,
    borderColor: theme.color.border,
    overflow: "hidden",
    gap: theme.spacing.sm,
  },
  textMomentAccent: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    width: 3,
    backgroundColor: theme.color.pink,
  },
  captionWithoutImage: {
    color: theme.color.textPrimary,
    fontFamily: theme.type.bodyMedium,
    fontSize: 18,
    lineHeight: 26,
  },
  spotRow: {
    marginTop: theme.spacing.sm,
    minHeight: 42,
    paddingVertical: 5,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  spotCopy: { flex: 1, minWidth: 0 },
  spotName: {
    color: theme.color.textPrimary,
    fontFamily: theme.type.bodyBold,
    fontSize: 14,
  },
  spotMeta: {
    marginTop: 2,
    color: theme.color.textSecondary,
    fontFamily: theme.type.body,
    fontSize: 12,
  },
  spotLink: {
    color: theme.color.pink,
    fontFamily: theme.type.bodyBold,
    fontSize: 12,
  },
  tags: {
    marginTop: theme.spacing.sm,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  tag: {
    minHeight: 28,
    paddingHorizontal: 10,
    borderRadius: theme.radius.pill,
    backgroundColor: "rgba(255,79,145,0.10)",
    borderWidth: 1,
    borderColor: "rgba(255,79,145,0.24)",
    alignItems: "center",
    justifyContent: "center",
  },
  tagText: {
    color: theme.color.pink,
    fontFamily: theme.type.bodyMedium,
    fontSize: 12,
  },
  tagMore: {
    minWidth: 28,
    minHeight: 28,
    borderRadius: theme.radius.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(246,240,232,0.06)",
    borderWidth: 1,
    borderColor: theme.color.border,
  },
  tagMoreText: {
    color: theme.color.textSecondary,
    fontFamily: theme.type.bodyMedium,
    fontSize: 12,
  },
  commentsLink: {
    marginTop: 5,
    color: theme.color.textSecondary,
    fontFamily: theme.type.body,
    fontSize: 13,
  },
  timestamp: {
    marginTop: 5,
    color: theme.color.textMuted,
    fontFamily: theme.type.body,
    fontSize: 12,
  },
});
