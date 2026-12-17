
import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';

import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQueryClient } from '@tanstack/react-query';

import { api, errMsg } from '@/api/client';
import type { Pass } from '@/api/types';
import { useMemberships, useMyPasses } from '@/hooks/queries';
import { colors, radius } from '@/lib/theme';

type CreatePassResponse = Pass & {
  code: string;
  directionsUrl?: string | null;
  shareMessage?: string;
  whatsappUrl?: string;
  smsSent?: boolean | null;
  emailSent?: boolean | null;
};

type CreatePassPayload = {
  organizationId: string;
  visitorName: string;
  validFrom: string;
  validUntil: string;
  visitorPhone?: string;
  purpose?: string;
  maxEntries: number;
};

const today = () => {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
};

const tomorrow = () => {
  const date = new Date();
  date.setDate(date.getDate() + 1);

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
};

const formatDate = (value: string) => {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString();
};

const getStatusLabel = (status: Pass['status']) => {
  switch (status) {
    case 'ACTIVE':
      return 'ACTIVE';
    case 'COMPLETED':
      return 'COMPLETED';
    case 'EXPIRED':
      return 'EXPIRED';
    case 'REVOKED':
      return 'REVOKED';
    default:
      return status;
  }
};

export default function VisitorsScreen() {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();

  const {
    data: memberships = [],
    isLoading: membershipsLoading,
    isError: membershipsError,
    refetch: refetchMemberships,
  } = useMemberships();

  const {
    data: allPasses = [],
    isLoading: passesLoading,
    isRefetching,
    isError: passesError,
    refetch: refetchPasses,
  } = useMyPasses();

  const [selectedOrgId, setSelectedOrgId] = useState('');
  const [modalVisible, setModalVisible] = useState(false);

  const [visitorName, setVisitorName] = useState('');
  const [visitorPhone, setVisitorPhone] = useState('');
  const [purpose, setPurpose] = useState('');
  const [validFrom, setValidFrom] = useState(today());
  const [validUntil, setValidUntil] = useState(tomorrow());
  const [maxEntries, setMaxEntries] = useState('1');

  const [inputError, setInputError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  // Only estates where the resident has an active membership.
  const estates = useMemo(
    () =>
      memberships.filter(
        (membership) =>
          membership.status === 'ACTIVE' &&
          membership.organization?.type === 'ESTATE',
      ),
    [memberships],
  );

  // Automatically select the first available estate.
  useEffect(() => {
    if (estates.length === 0) {
      setSelectedOrgId('');
      return;
    }

    const selectionExists = estates.some(
      (membership) => membership.organizationId === selectedOrgId,
    );

    if (!selectionExists) {
      setSelectedOrgId(estates[0].organizationId);
    }
  }, [estates, selectedOrgId]);

  const selectedEstate = useMemo(
    () =>
      estates.find(
        (membership) => membership.organizationId === selectedOrgId,
      )?.organization,
    [estates, selectedOrgId],
  );

  // The API returns passes across all the resident's estates.
  // Display only passes belonging to the selected estate.
  const passes = useMemo(
    () =>
      allPasses.filter(
        (pass) => pass.organizationId === selectedOrgId,
      ),
    [allPasses, selectedOrgId],
  );

  const activeCount = useMemo(
    () => passes.filter((pass) => pass.status === 'ACTIVE').length,
    [passes],
  );

  const resetForm = useCallback(() => {
    setVisitorName('');
    setVisitorPhone('');
    setPurpose('');
    setValidFrom(today());
    setValidUntil(tomorrow());
    setMaxEntries('1');
    setInputError('');
  }, []);

  const openModal = useCallback(() => {
    resetForm();
    setModalVisible(true);
  }, [resetForm]);

  const closeModal = useCallback(() => {
    setModalVisible(false);
    resetForm();
  }, [resetForm]);

  const refresh = useCallback(async () => {
    await Promise.all([
      refetchMemberships(),
      refetchPasses(),
    ]);
  }, [refetchMemberships, refetchPasses]);

  const generatePass = useCallback(async () => {
    const name = visitorName.trim();
    const phone = visitorPhone.trim();
    const visitPurpose = purpose.trim();

    if (!selectedOrgId) {
      setInputError('Please select an estate first.');
      return;
    }

    if (!name) {
      setInputError("Please enter the visitor's name.");
      return;
    }

    if (!validFrom.trim() || !validUntil.trim()) {
      setInputError('Please enter both visit dates.');
      return;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(validFrom.trim())) {
      setInputError('Start date must use YYYY-MM-DD format.');
      return;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(validUntil.trim())) {
      setInputError('Expiry date must use YYYY-MM-DD format.');
      return;
    }

    const startDate = new Date(`${validFrom.trim()}T00:00:00`);
    const endDate = new Date(`${validUntil.trim()}T23:59:59.999`);

    if (
      Number.isNaN(startDate.getTime()) ||
      Number.isNaN(endDate.getTime())
    ) {
      setInputError('Please enter valid visit dates.');
      return;
    }

    if (endDate <= startDate) {
      setInputError('The expiry date must be after the start date.');
      return;
    }

    const entries = Number(maxEntries);

    if (
      !Number.isInteger(entries) ||
      entries < 1 ||
      entries > 1000
    ) {
      setInputError('Entries must be between 1 and 1000.');
      return;
    }

    const payload: CreatePassPayload = {
      organizationId: selectedOrgId,
      visitorName: name,
      validFrom: startDate.toISOString(),
      validUntil: endDate.toISOString(),
      maxEntries: entries,
      ...(phone ? { visitorPhone: phone } : {}),
      ...(visitPurpose ? { purpose: visitPurpose } : {}),
    };

    setSubmitting(true);
    setInputError('');

    try {
      const response = await api.post<CreatePassResponse>(
        '/visitors',
        payload,
      );

      const createdPass = response.data;

      await queryClient.invalidateQueries({
        queryKey: ['passes'],
      });

      setModalVisible(false);
      resetForm();

      // The backend returns the code only when the pass is created.
      // Existing passes do not expose the original code again.
      Alert.alert(
        'Gate pass created',
        `Visitor: ${createdPass.visitorName}\n\nEntry code: ${createdPass.code}\n\nPlease save or share this code with your visitor. It may not be available again.`,
        [{ text: 'Done' }],
      );
    } catch (error) {
      setInputError(errMsg(error));
    } finally {
      setSubmitting(false);
    }
  }, [
    visitorName,
    visitorPhone,
    purpose,
    validFrom,
    validUntil,
    maxEntries,
    selectedOrgId,
    queryClient,
    resetForm,
  ]);

  const revokePass = useCallback(
    (pass: Pass) => {
      Alert.alert(
        'Revoke visitor pass',
        `Are you sure you want to revoke the pass for ${pass.visitorName}?`,
        [
          {
            text: 'Cancel',
            style: 'cancel',
          },
          {
            text: 'Revoke pass',
            style: 'destructive',
            onPress: async () => {
              setRevokingId(pass.id);

              try {
                await api.patch(`/visitors/${pass.id}/revoke`);

                await queryClient.invalidateQueries({
                  queryKey: ['passes'],
                });

                Alert.alert(
                  'Pass revoked',
                  'The visitor pass has been revoked successfully.',
                );
              } catch (error) {
                Alert.alert(
                  'Unable to revoke pass',
                  errMsg(error),
                );
              } finally {
                setRevokingId(null);
              }
            },
          },
        ],
      );
    },
    [queryClient],
  );

  const renderPassItem = useCallback(
    ({ item }: { item: Pass }) => {
      const isActive = item.status === 'ACTIVE';
      const isRevoking = revokingId === item.id;

      return (
        <View style={styles.card}>
          <View style={styles.passHeader}>
            <View style={styles.nameWrap}>
              <Text style={styles.guestName}>
                {item.visitorName}
              </Text>

              {!!item.purpose && (
                <Text style={styles.purposeText}>
                  {item.purpose}
                </Text>
              )}

              <Text style={styles.validText}>
                Valid from: {formatDate(item.validFrom)}
              </Text>

              <Text style={styles.validText}>
                Valid until: {formatDate(item.validUntil)}
              </Text>
            </View>

            <View
              style={[
                styles.statusBadge,
                isActive
                  ? styles.statusActive
                  : styles.statusInactive,
              ]}
            >
              <Text
                style={[
                  styles.statusText,
                  isActive
                    ? styles.statusTextActive
                    : styles.statusTextInactive,
                ]}
              >
                {getStatusLabel(item.status)}
              </Text>
            </View>
          </View>

          <View style={styles.passFooter}>
            <View>
              <Text style={styles.entriesText}>
                Entries used: {item.entriesUsed}/{item.maxEntries}
              </Text>

              {!!item.visitorPhone && (
                <Text style={styles.phoneText}>
                  {item.visitorPhone}
                </Text>
              )}
            </View>

            {isActive && (
              <Pressable
                style={({ pressed }) => [
                  styles.revokeButton,
                  pressed && styles.buttonPressed,
                ]}
                onPress={() => revokePass(item)}
                disabled={isRevoking}
                accessibilityRole="button"
                accessibilityLabel={`Revoke pass for ${item.visitorName}`}
              >
                {isRevoking ? (
                  <ActivityIndicator
                    size="small"
                    color="#BE123C"
                  />
                ) : (
                  <Text style={styles.revokeText}>
                    Revoke
                  </Text>
                )}
              </Pressable>
            )}
          </View>
        </View>
      );
    },
    [revokePass, revokingId],
  );

  const loading = membershipsLoading || passesLoading;

  return (
    <View style={styles.screen}>
      <FlatList
        data={passes}
        keyExtractor={(item) => item.id}
        renderItem={renderPassItem}
        refreshControl={
          <RefreshControl
            refreshing={isRefetching}
            onRefresh={refresh}
            tintColor={colors.primary}
          />
        }
        contentContainerStyle={[
          styles.listContainer,
          {
            paddingTop: Math.max(insets.top, 20) + 12,
            paddingBottom: Math.max(insets.bottom, 20) + 24,
          },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={styles.title}>
              Visitor Access
            </Text>

            <Text style={styles.subtitle}>
              Manage visitor passes across all your estates.
            </Text>

            <Text style={styles.sectionLabel}>
              SELECT ESTATE
            </Text>

            {membershipsLoading ? (
              <ActivityIndicator
                color={colors.primary}
                style={styles.estateLoader}
              />
            ) : estates.length === 0 ? (
              <View style={styles.emptyEstate}>
                <Text style={styles.emptyEstateTitle}>
                  No estate memberships found
                </Text>

                <Text style={styles.emptyEstateSubtitle}>
                  You will see estates here after an estate
                  administrator adds you as an active resident.
                </Text>
              </View>
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.estateList}
              >
                {estates.map((membership) => {
                  const selected =
                    membership.organizationId === selectedOrgId;

                  return (
                    <Pressable
                      key={membership.organizationId}
                      onPress={() =>
                        setSelectedOrgId(membership.organizationId)
                      }
                      style={[
                        styles.estateChip,
                        selected && styles.estateChipSelected,
                      ]}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                    >
                      <Text
                        style={[
                          styles.estateChipText,
                          selected && styles.estateChipTextSelected,
                        ]}
                      >
                        {membership.organization.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}

            {!!selectedEstate && (
              <>
                <View style={styles.summaryCard}>
                  <View style={styles.summaryText}>
                    <Text style={styles.summaryTitle}>
                      {selectedEstate.name}
                    </Text>

                    <Text style={styles.summarySubtitle}>
                      Visitor passes for this estate
                    </Text>
                  </View>

                  <View style={styles.countBadge}>
                    <Text style={styles.countNumber}>
                      {activeCount}
                    </Text>

                    <Text style={styles.countLabel}>
                      ACTIVE
                    </Text>
                  </View>
                </View>

                <Pressable
                  style={({ pressed }) => [
                    styles.createButton,
                    pressed && styles.buttonPressed,
                  ]}
                  onPress={openModal}
                  accessibilityRole="button"
                  accessibilityLabel="Create a new visitor gate pass"
                >
                  <Text style={styles.createButtonText}>
                    + Create New Gate Pass
                  </Text>
                </Pressable>
              </>
            )}

            {(membershipsError || passesError) && (
              <View style={styles.errorBanner}>
                <Text style={styles.errorBannerText}>
                  Unable to load some visitor information.
                  Pull down to try again.
                </Text>
              </View>
            )}

            <Text style={styles.listHeading}>
              {selectedEstate
                ? `Passes for ${selectedEstate.name}`
                : 'Visitor passes'}
            </Text>
          </View>
        }
        ListEmptyComponent={
  loading ? (
    <ActivityIndicator
      color={colors.primary}
      size="large"
      style={styles.loading}
    />
  ) : (
    <View style={styles.emptyState}>
      <Text style={styles.emptyTitle}>
        {estates.length > 0
          ? 'No visitor passes yet'
          : 'No estates available'}
      </Text>

      <Text style={styles.emptySubtitle}>
        {estates.length > 0
          ? 'Create a gate pass for a guest, contractor, or delivery visitor.'
          : 'You will see visitor passes here after joining an estate.'}
      </Text>
    </View>
  )
}
      />

      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={closeModal}
        statusBarTranslucent
      >
        <View style={styles.modalOverlay}>
          <Pressable
            style={styles.modalBackdrop}
            onPress={closeModal}
            accessibilityRole="button"
            accessibilityLabel="Close gate pass dialog"
          />

          <View style={styles.modalContent}>
            <View style={styles.modalHandle} />

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              <Text style={styles.modalTitle}>
                Generate Gate Pass
              </Text>

              <Text style={styles.modalSubtitle}>
                Create a visitor pass for{' '}
                {selectedEstate?.name ?? 'your estate'}.
              </Text>

              <Text style={styles.fieldLabel}>
                Visitor's name *
              </Text>

              <TextInput
                style={styles.input}
                placeholder="e.g. Samuel (Electrician)"
                placeholderTextColor={colors.muted}
                value={visitorName}
                onChangeText={(value) => {
                  setVisitorName(value);
                  setInputError('');
                }}
                autoCapitalize="words"
                autoCorrect={false}
                maxLength={120}
              />

              <Text style={styles.fieldLabel}>
                Phone number
              </Text>

              <TextInput
                style={styles.input}
                placeholder="Visitor's phone number"
                placeholderTextColor={colors.muted}
                value={visitorPhone}
                onChangeText={setVisitorPhone}
                keyboardType="phone-pad"
                maxLength={30}
              />

              <Text style={styles.fieldLabel}>
                Purpose of visit
              </Text>

              <TextInput
                style={[styles.input, styles.multilineInput]}
                placeholder="e.g. Family visit, plumbing work..."
                placeholderTextColor={colors.muted}
                value={purpose}
                onChangeText={setPurpose}
                multiline
                maxLength={500}
              />

              <Text style={styles.fieldLabel}>
                Valid from (YYYY-MM-DD) *
              </Text>

              <TextInput
                style={styles.input}
                value={validFrom}
                onChangeText={setValidFrom}
                placeholder="2026-12-17"
                placeholderTextColor={colors.muted}
                autoCapitalize="none"
              />

              <Text style={styles.fieldLabel}>
                Valid until (YYYY-MM-DD) *
              </Text>

              <TextInput
                style={styles.input}
                value={validUntil}
                onChangeText={setValidUntil}
                placeholder="2026-12-18"
                placeholderTextColor={colors.muted}
                autoCapitalize="none"
              />

              <Text style={styles.fieldLabel}>
                Maximum entries
              </Text>

              <TextInput
                style={styles.input}
                value={maxEntries}
                onChangeText={setMaxEntries}
                keyboardType="number-pad"
                placeholder="1"
                placeholderTextColor={colors.muted}
              />

              {!!inputError && (
                <Text
                  style={styles.errorText}
                  accessibilityRole="alert"
                >
                  {inputError}
                </Text>
              )}

              <View style={styles.modalActions}>
                <Pressable
                  style={({ pressed }) => [
                    styles.modalBtn,
                    styles.cancelBtn,
                    pressed && styles.buttonPressed,
                  ]}
                  onPress={closeModal}
                  disabled={submitting}
                  accessibilityRole="button"
                >
                  <Text style={styles.cancelText}>
                    Cancel
                  </Text>
                </Pressable>

                <Pressable
                  style={({ pressed }) => [
                    styles.modalBtn,
                    styles.confirmBtn,
                    pressed && styles.buttonPressed,
                    submitting && styles.disabledButton,
                  ]}
                  onPress={generatePass}
                  disabled={submitting}
                  accessibilityRole="button"
                >
                  {submitting ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.confirmText}>
                      Generate Code
                    </Text>
                  )}
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.bg,
  },

  listContainer: {
    paddingHorizontal: 20,
    flexGrow: 1,
  },

  header: {
    marginBottom: 16,
  },

  title: {
    fontSize: 26,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: -0.4,
  },

  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.muted,
    marginTop: 4,
    marginBottom: 22,
  },

  sectionLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    color: colors.muted,
    marginBottom: 10,
  },

  estateList: {
    gap: 9,
    paddingBottom: 16,
  },

  estateChip: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },

  estateChipSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },

  estateChipText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },

  estateChipTextSelected: {
    color: '#FFFFFF',
  },

  estateLoader: {
    paddingVertical: 18,
  },

  emptyEstate: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 16,
  },

  emptyEstateTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.text,
  },

  emptyEstateSubtitle: {
    fontSize: 12,
    color: colors.muted,
    lineHeight: 18,
    marginTop: 5,
  },

  summaryCard: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },

  summaryText: {
    flex: 1,
    paddingRight: 12,
  },

  summaryTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
  },

  summarySubtitle: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 4,
  },

  countBadge: {
    backgroundColor: colors.primarySoft,
    borderRadius: radius.md,
    minWidth: 65,
    padding: 9,
    alignItems: 'center',
  },

  countNumber: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.primary,
  },

  countLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: colors.primary,
    letterSpacing: 0.7,
  },

  createButton: {
    minHeight: 52,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    marginBottom: 24,
    shadowColor: colors.primary,
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },

  createButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },

  listHeading: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
    marginBottom: 14,
  },

  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 18,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: colors.primary,
    shadowOpacity: 0.05,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },

  passHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },

  nameWrap: {
    flex: 1,
    paddingRight: 10,
  },

  guestName: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },

  purposeText: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 4,
  },

  validText: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 5,
  },

  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },

  statusActive: {
    backgroundColor: '#DCFCE7',
  },

  statusInactive: {
    backgroundColor: '#F3F4F6',
  },

  statusText: {
    fontSize: 10,
    fontWeight: '800',
  },

  statusTextActive: {
    color: colors.success,
  },

  statusTextInactive: {
    color: colors.muted,
  },

  passFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    marginTop: 14,
    paddingTop: 12,
  },

  entriesText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
  },

  phoneText: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 4,
  },

  revokeButton: {
    borderWidth: 1,
    borderColor: '#FDA4AF',
    backgroundColor: '#FFF1F2',
    borderRadius: radius.md,
    paddingHorizontal: 13,
    paddingVertical: 8,
    minWidth: 75,
    alignItems: 'center',
  },

  revokeText: {
    color: '#BE123C',
    fontSize: 12,
    fontWeight: '800',
  },

  emptyState: {
    alignItems: 'center',
    paddingVertical: 36,
  },

  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },

  emptySubtitle: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 6,
    textAlign: 'center',
    lineHeight: 19,
  },

  loading: {
    paddingVertical: 35,
  },

  errorBanner: {
    backgroundColor: '#FFF1F2',
    borderRadius: radius.md,
    padding: 12,
    marginBottom: 16,
  },

  errorBannerText: {
    color: '#BE123C',
    fontSize: 12,
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },

  modalBackdrop: {
    ...StyleSheet.absoluteFill,
  },

  modalContent: {
    backgroundColor: colors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    paddingBottom: 32,
    maxHeight: '90%',
  },

  modalHandle: {
    width: 40,
    height: 4,
    borderRadius: 999,
    backgroundColor: colors.border,
    alignSelf: 'center',
    marginBottom: 20,
  },

  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.text,
  },

  modalSubtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.muted,
    marginTop: 4,
    marginBottom: 18,
  },

  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 7,
    marginTop: 12,
  },

  input: {
    minHeight: 50,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    fontSize: 14,
    color: colors.text,
  },

  multilineInput: {
    minHeight: 80,
    paddingTop: 12,
    textAlignVertical: 'top',
  },

  errorText: {
    fontSize: 12,
    color: '#BE123C',
    marginTop: 10,
  },

  modalActions: {
    flexDirection: 'row',
    marginTop: 22,
    marginBottom: 10,
  },

  modalBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },

  cancelBtn: {
    backgroundColor: '#F3F4F6',
    marginRight: 5,
  },

  confirmBtn: {
    backgroundColor: colors.primary,
    marginLeft: 5,
  },

  cancelText: {
    color: colors.text,
    fontWeight: '700',
  },

  confirmText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },

  disabledButton: {
    opacity: 0.65,
  },

  buttonPressed: {
    opacity: 0.8,
  },
});
