import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, TextInput,
  ActivityIndicator, Alert, Modal, ScrollView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { transactionAPI } from '../../services/api';
import { getAllChitTransactions } from '../../services/chitService';
import { expenseAPI } from '../../services/expenseService';
import { useAuth } from '../../context/AuthContext';

const GOLD = '#D4AF37';
const DARK_BROWN = '#4B2E05';
const BG = '#F8F4E8';

export default function TransactionManagementScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const isAdmin = user?.role === 'SuperAdmin' || user?.role === 'Admin';

  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState('All');

  // Edit state
  const [editingBill, setEditingBill] = useState(null);
  const [editItems, setEditItems] = useState([]);
  const [editSaving, setEditSaving] = useState(false);

  // Delete state
  const [deletingId, setDeletingId] = useState(null);

  const filters = ['All', 'B2B', 'B2C', 'B2D', 'LINE STOCK', 'CHIT FUND', 'EXPENSE', 'Today', 'This Week', 'This Month'];

  useEffect(() => {
    fetchTransactions();
  }, []);

  const fetchTransactions = async () => {
    try {
      setLoading(true);
      const [res, chitRes, expRes, lsRes] = await Promise.all([
        transactionAPI.getAll(),
        getAllChitTransactions(),
        expenseAPI.getAll(),
        require('../../services/api').lineStockAPI.getTransactions({ limit: 100 })
      ]);

      let allData = [];
      if (res.data && res.data.success) {
        allData = [...res.data.data];
      }

      if (chitRes && chitRes.success) {
        const chitData = chitRes.data.map(c => ({
          ...c,
          transactionType: 'CHIT FUND',
          transactionSubtype: 'CHIT_PAYMENT',
          finalAmount: c.amount,
          paymentMode: 'Cash',
          status: 'PAID',
          isChit: true,
          customerId: c.customerId || { customerName: 'Unknown', phoneNumber: '' }
        }));
        allData = [...allData, ...chitData];
      }

      if (expRes && expRes.success) {
        const expData = expRes.data.map(e => ({
          ...e,
          _id: e._id,
          transactionType: 'EXPENSE',
          transactionSubtype: e.expenseType.toUpperCase(),
          finalAmount: e.amount,
          paymentMode: 'Cash',
          status: 'PAID',
          isExpense: true,
          customerId: {
            customerName: e.expenseName,
            phoneNumber: e.createdBy?.name || 'System'
          },
          createdAt: e.expenseDate
        }));
        allData = [...allData, ...expData];
      }

      if (lsRes && lsRes.data && lsRes.data.success) {
        const lsData = lsRes.data.data.map(ls => ({
          ...ls,
          _id: ls._id,
          transactionType: 'LINE STOCK',
          transactionSubtype: 'ISSUE',
          finalAmount: ls.totalGram,
          paymentMode: 'Gram',
          status: ls.status,
          isLineStock: true,
          createdAt: ls.issueDate
        }));
        allData = [...allData, ...lsData];
      }

      allData.sort((a, b) => new Date(b.createdAt || b.paymentDate) - new Date(a.createdAt || a.paymentDate));

      setTransactions(allData);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  // ─── Edit Handlers ────────────────────────────────────────────────────────

  const handleEditBill = async (item) => {
    try {
      const res = await transactionAPI.getById(item._id);
      if (!res.data?.success) {
        Alert.alert('Error', 'Could not load bill details.');
        return;
      }
      const bill = res.data.data;
      const mapped = (bill.issueItems || []).map(i => ({
        stockId: i.stockId,
        itemNumber: i.itemNumber || i.stockId?.itemNumber || '',
        itemName: i.itemName || '',
        count: i.count,
        unitWeight: i.count > 0 ? i.weight / i.count : i.weight,
        unitAmount: i.count > 0 ? i.amount / i.count : i.amount,
        unitPurity: i.count > 0 ? i.purity / i.count : i.purity,
      }));
      setEditItems(mapped);
      setEditingBill(bill);
    } catch (err) {
      Alert.alert('Error', 'Failed to load bill for editing.');
    }
  };

  const handleEditItemCount = (idx, delta) => {
    setEditItems(prev => prev.map((it, i) => {
      if (i !== idx) return it;
      const newCount = Math.max(1, it.count + delta);
      return {
        ...it,
        count: newCount,
        weight: it.unitWeight * newCount,
        amount: it.unitAmount * newCount,
        purity: it.unitPurity * newCount,
      };
    }));
  };

  const handleRemoveEditItem = (idx) => {
    if (editItems.length <= 1) {
      Alert.alert('Cannot Remove', 'A bill must have at least one item.');
      return;
    }
    setEditItems(prev => prev.filter((_, i) => i !== idx));
  };

  const handleSaveEdit = async () => {
    if (!editingBill) return;
    setEditSaving(true);
    try {
      const payload = {
        issueItems: editItems.map(it => ({
          stockId: typeof it.stockId === 'object' ? it.stockId._id : it.stockId,
          itemNumber: it.itemNumber,
          itemName: it.itemName,
          count: it.count,
          weight: it.unitWeight * it.count,
          amount: it.unitAmount * it.count,
          purity: it.unitPurity * it.count,
        })),
      };
      const res = await transactionAPI.update(editingBill._id, payload);
      if (res.data?.success) {
        setEditingBill(null);
        setEditItems([]);
        fetchTransactions();
      } else {
        Alert.alert('Error', res.data?.message || 'Failed to update bill.');
      }
    } catch (err) {
      Alert.alert('Error', err.response?.data?.message || 'Failed to update bill.');
    } finally {
      setEditSaving(false);
    }
  };

  // ─── Delete Handler ───────────────────────────────────────────────────────

  const handleDeleteBill = (item) => {
    Alert.alert(
      'Delete Bill',
      `Delete bill #${item._id.slice(-6).toUpperCase()}? This will restore stock and reverse customer balance.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setDeletingId(item._id);
            try {
              const res = await transactionAPI.delete(item._id);
              if (res.data?.success) {
                setTransactions(prev => prev.filter(t => t._id !== item._id));
              } else {
                Alert.alert('Error', res.data?.message || 'Failed to delete bill.');
              }
            } catch (err) {
              Alert.alert('Error', err.response?.data?.message || 'Failed to delete bill.');
            } finally {
              setDeletingId(null);
            }
          },
        },
      ]
    );
  };

  // ─── Filter ───────────────────────────────────────────────────────────────

  const getFilteredData = () => {
    let data = transactions;

    if (search) {
      const lowerSearch = search.toLowerCase();
      data = data.filter(t =>
        (t._id.slice(-6).toLowerCase().includes(lowerSearch)) ||
        (t.customerId?.customerName?.toLowerCase().includes(lowerSearch)) ||
        (t.customerId?.phoneNumber?.includes(lowerSearch))
      );
    }

    if (activeFilter !== 'All') {
      const now = new Date();
      if (['B2B', 'B2C', 'B2D', 'CHIT FUND', 'EXPENSE', 'LINE STOCK'].includes(activeFilter)) {
        data = data.filter(t => t.transactionType === activeFilter);
      } else if (activeFilter === 'Today') {
        data = data.filter(t => new Date(t.createdAt).toDateString() === now.toDateString());
      } else if (activeFilter === 'This Week') {
        const startOfWeek = new Date(now.setDate(now.getDate() - now.getDay()));
        data = data.filter(t => new Date(t.createdAt) >= startOfWeek);
      } else if (activeFilter === 'This Month') {
        data = data.filter(t => new Date(t.createdAt).getMonth() === now.getMonth() && new Date(t.createdAt).getFullYear() === now.getFullYear());
      }
    }

    return data;
  };

  // Whether this transaction supports edit/delete (regular bills only)
  const isEditableBill = (item) =>
    !item.isChit &&
    !item.isExpense &&
    !item.isLineStock &&
    item.transactionSubtype !== 'SETTLEMENT' &&
    item.transactionType !== 'LINE_STOCK_SETTLEMENT';

  // ─── Render ───────────────────────────────────────────────────────────────

  const renderTransaction = ({ item }) => {
    const collected = item.paymentMode === 'Gold'
      ? (item.goldConvertedAmount || 0)
      : (item.paymentDetails?.amount || 0);

    const outstanding = item.outstandingAmount || (item.finalAmount - collected) || 0;
    const status = item.status || (outstanding <= 0 ? 'PAID' : 'PARTIAL');
    const isDeleting = deletingId === item._id;
    const canEdit = isAdmin && isEditableBill(item);

    return (
      <TouchableOpacity
        style={styles.card}
        onPress={() => {
          if (item.isLineStock) {
            navigation.navigate('LineStockBillPreview', { transactionId: item._id });
          } else if (item.isChit) {
            navigation.navigate('ChitBillPreview', { transaction: item, customer: item.customerId });
          } else if (item.isExpense) {
            navigation.navigate('ExpenseDetail', { expense: item });
          } else if (item.transactionType === 'LINE_STOCK_SETTLEMENT') {
            navigation.navigate('LineStockSettlementBillPreview', { settlementId: item.transactionNumber || item._id });
          } else {
            navigation.navigate('BillPreviewPlaceholder', { transactionId: item._id, type: item.transactionType });
          }
        }}
        activeOpacity={0.85}
      >
        <View style={styles.cardHeader}>
          <Text style={styles.billNo}>#{item._id.slice(-6).toUpperCase()}</Text>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <View style={styles.typeBadge}><Text style={styles.typeText}>{item.transactionType}</Text></View>
            <View style={[styles.typeBadge, { backgroundColor: '#E3F2FD' }]}>
              <Text style={[styles.typeText, { color: '#1565C0' }]}>{(item.transactionSubtype || 'TRANSACTION').replace('_', ' ')}</Text>
            </View>
            <View style={[styles.typeBadge, { backgroundColor: status === 'PAID' ? '#E8F5E9' : '#FFF3E0' }]}>
              <Text style={[styles.typeText, { color: status === 'PAID' ? '#2E7D32' : '#E65100' }]}>{status}</Text>
            </View>
          </View>
        </View>

        <Text style={styles.customerName}>{item.customerId?.customerName || 'Unknown Customer'}</Text>

        <View style={styles.dateRow}>
          <MaterialCommunityIcons name="calendar-clock" size={14} color="#666" />
          <Text style={styles.dateText}>
            {new Date(item.createdAt || item.paymentDate).toLocaleDateString('en-GB')}{' '}
            {new Date(item.createdAt || item.paymentDate).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
          </Text>
        </View>

        <View style={styles.amountsRow}>
          <View style={styles.amtCol}>
            <Text style={styles.amtLabel}>Subtotal</Text>
            <Text style={styles.amtVal}>₹{item.finalAmount?.toLocaleString('en-IN') || 0}</Text>
          </View>
          <View style={styles.amtCol}>
            <Text style={styles.amtLabel}>Collected</Text>
            <Text style={styles.amtVal}>₹{collected.toLocaleString('en-IN')}</Text>
          </View>
          <View style={styles.amtCol}>
            <Text style={styles.amtLabel}>Outstanding</Text>
            <Text style={[styles.finalVal, { color: outstanding > 0 ? '#D32F2F' : '#2E7D32' }]}>
              ₹{outstanding.toLocaleString('en-IN')}
            </Text>
            {item.outstandingGram > 0 && (
              <Text style={{ fontSize: 10, color: '#D32F2F', fontWeight: 'bold' }}>
                {item.outstandingGram.toFixed(3)}g
              </Text>
            )}
          </View>
        </View>

        {/* Edit / Delete row — admin only, regular bills only */}
        {canEdit && (
          <View style={styles.actionRow}>
            <TouchableOpacity
              style={styles.editBtn}
              onPress={() => handleEditBill(item)}
              activeOpacity={0.8}
            >
              <MaterialCommunityIcons name="pencil-outline" size={14} color={DARK_BROWN} />
              <Text style={styles.editBtnText}>Edit</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.deleteBtn}
              onPress={() => handleDeleteBill(item)}
              disabled={isDeleting}
              activeOpacity={0.8}
            >
              {isDeleting ? (
                <ActivityIndicator size="small" color="#FFF" />
              ) : (
                <>
                  <MaterialCommunityIcons name="trash-can-outline" size={14} color="#FFF" />
                  <Text style={styles.deleteBtnText}>Delete</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        )}
      </TouchableOpacity>
    );
  };

  // ─── Edit Modal totals ────────────────────────────────────────────────────
  const editTotal = editItems.reduce((s, i) => s + (i.unitAmount * i.count), 0);
  const editGst = editingBill?.gstDetails?.isOn
    ? editTotal * ((editingBill.gstDetails.cgstPercent + editingBill.gstDetails.sgstPercent) / 100)
    : 0;
  const editFinal = editTotal + editGst;

  // ─── JSX ─────────────────────────────────────────────────────────────────

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <MaterialCommunityIcons name="arrow-left" size={24} color={DARK_BROWN} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Transactions</Text>
        <View style={{ width: 40 }} />
      </View>

      <View style={styles.searchContainer}>
        <MaterialCommunityIcons name="magnify" size={20} color="#888" style={styles.searchIcon} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search Bill No, Customer Name, Phone"
          value={search}
          onChangeText={setSearch}
        />
      </View>

      <View style={styles.filtersWrapper}>
        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={filters}
          keyExtractor={(item) => item}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={[styles.filterChip, activeFilter === item && styles.activeFilterChip]}
              onPress={() => setActiveFilter(item)}
            >
              <Text style={[styles.filterText, activeFilter === item && styles.activeFilterText]}>{item}</Text>
            </TouchableOpacity>
          )}
          contentContainerStyle={{ paddingHorizontal: 16 }}
        />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={GOLD} />
        </View>
      ) : (
        <FlatList
          data={getFilteredData()}
          keyExtractor={item => item._id}
          renderItem={renderTransaction}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={<Text style={styles.emptyText}>No transactions found.</Text>}
        />
      )}

      {/* ─── Edit Bill Modal ─── */}
      <Modal
        visible={!!editingBill}
        animationType="slide"
        transparent
        onRequestClose={() => { setEditingBill(null); setEditItems([]); }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                Edit Bill #{editingBill?._id?.slice(-6).toUpperCase()}
              </Text>
              <TouchableOpacity onPress={() => { setEditingBill(null); setEditItems([]); }}>
                <MaterialCommunityIcons name="close" size={22} color={DARK_BROWN} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 20 }} showsVerticalScrollIndicator={false}>
              {editItems.map((it, idx) => (
                <View key={idx} style={styles.editItemCard}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <View>
                      <Text style={styles.editItemName}>{it.itemName || it.itemNumber || 'Item'}</Text>
                      {it.itemNumber ? <Text style={styles.editItemSub}>#{it.itemNumber}</Text> : null}
                    </View>
                    <TouchableOpacity onPress={() => handleRemoveEditItem(idx)} style={styles.removeBtn}>
                      <MaterialCommunityIcons name="close-circle-outline" size={20} color="#C0392B" />
                    </TouchableOpacity>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={styles.editItemMeta}>
                      {(it.unitWeight || 0).toFixed(3)}g/pc · ₹{(it.unitAmount || 0).toFixed(2)}/pc
                    </Text>
                    <View style={styles.countRow}>
                      <TouchableOpacity style={styles.countBtn} onPress={() => handleEditItemCount(idx, -1)}>
                        <MaterialCommunityIcons name="minus" size={16} color={DARK_BROWN} />
                      </TouchableOpacity>
                      <Text style={styles.countVal}>{it.count}</Text>
                      <TouchableOpacity style={styles.countBtn} onPress={() => handleEditItemCount(idx, 1)}>
                        <MaterialCommunityIcons name="plus" size={16} color={DARK_BROWN} />
                      </TouchableOpacity>
                    </View>
                  </View>
                  <Text style={styles.editItemTotal}>
                    Total: {(it.unitWeight * it.count).toFixed(3)}g · ₹{(it.unitAmount * it.count).toFixed(2)}
                  </Text>
                </View>
              ))}

              <View style={styles.modalTotalsBox}>
                <View style={styles.totalRow}>
                  <Text style={styles.totalLabel}>Items Total</Text>
                  <Text style={styles.totalVal}>₹{editTotal.toFixed(2)}</Text>
                </View>
                {editGst > 0 && (
                  <View style={styles.totalRow}>
                    <Text style={styles.totalLabel}>GST</Text>
                    <Text style={styles.totalVal}>₹{editGst.toFixed(2)}</Text>
                  </View>
                )}
                <View style={[styles.totalRow, { borderTopWidth: 1, borderTopColor: '#E5D8C0', paddingTop: 8, marginTop: 4 }]}>
                  <Text style={[styles.totalLabel, { fontWeight: '800', color: DARK_BROWN }]}>Final Amount</Text>
                  <Text style={[styles.totalVal, { fontWeight: '800', fontSize: 16, color: DARK_BROWN }]}>₹{editFinal.toFixed(2)}</Text>
                </View>
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => { setEditingBill(null); setEditItems([]); }}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.saveBtn, editSaving && { opacity: 0.6 }]}
                onPress={handleSaveEdit}
                disabled={editSaving}
              >
                {editSaving ? (
                  <ActivityIndicator color={DARK_BROWN} size="small" />
                ) : (
                  <Text style={styles.saveBtnText}>Save Changes</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BG },
  header: { flexDirection: 'row', alignItems: 'center', padding: 16 },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#FFF', elevation: 2, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 18, fontWeight: '800', color: DARK_BROWN },

  searchContainer: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFF', marginHorizontal: 16, borderRadius: 12, paddingHorizontal: 12, height: 46, elevation: 2, marginBottom: 12 },
  searchIcon: { marginRight: 8 },
  searchInput: { flex: 1, fontSize: 14, color: '#333' },

  filtersWrapper: { marginBottom: 10, height: 36 },
  filterChip: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20, backgroundColor: '#FFF', marginRight: 8, elevation: 1, borderWidth: 1, borderColor: '#EEE' },
  activeFilterChip: { backgroundColor: GOLD, borderColor: GOLD },
  filterText: { fontSize: 12, fontWeight: '600', color: '#666' },
  activeFilterText: { color: '#FFF' },

  listContent: { padding: 16, paddingBottom: 100 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  emptyText: { textAlign: 'center', color: '#888', marginTop: 40 },

  card: { backgroundColor: '#FFF', borderRadius: 12, padding: 16, marginBottom: 12, elevation: 2 },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  billNo: { fontSize: 16, fontWeight: '800', color: DARK_BROWN },
  typeBadge: { backgroundColor: 'rgba(212,175,55,0.15)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  typeText: { fontSize: 10, fontWeight: '700', color: DARK_BROWN },
  customerName: { fontSize: 15, fontWeight: '700', color: '#333', marginBottom: 4 },
  dateRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  dateText: { fontSize: 12, color: '#666', marginLeft: 6 },
  amountsRow: { flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, borderColor: '#F0F0F0', paddingTop: 12 },
  amtCol: { flex: 1, alignItems: 'center' },
  amtLabel: { fontSize: 10, color: '#888', marginBottom: 2 },
  amtVal: { fontSize: 13, fontWeight: '600', color: '#444' },
  finalVal: { fontSize: 14, fontWeight: '800', color: '#2E7D32' },

  // Action row
  actionRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F5EDD8',
    paddingTop: 10,
  },
  editBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: GOLD,
    borderRadius: 8,
    paddingVertical: 8,
  },
  editBtnText: { fontSize: 13, fontWeight: '700', color: DARK_BROWN },
  deleteBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: '#C0392B',
    borderRadius: 8,
    paddingVertical: 8,
  },
  deleteBtnText: { fontSize: 13, fontWeight: '700', color: '#FFF' },

  // Modal
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: '#FFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingBottom: 30,
    maxHeight: '85%',
  },
  modalHandle: { width: 40, height: 4, backgroundColor: '#E0D6C8', borderRadius: 2, alignSelf: 'center', marginTop: 12, marginBottom: 8 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#F0E8D0', marginBottom: 16 },
  modalTitle: { fontSize: 16, fontWeight: '800', color: DARK_BROWN },

  editItemCard: {
    backgroundColor: '#FDFAF3',
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#F0E6D0',
  },
  editItemName: { fontSize: 14, fontWeight: '700', color: DARK_BROWN },
  editItemSub: { fontSize: 11, color: '#A08850', marginTop: 1 },
  editItemMeta: { fontSize: 12, color: '#8A6822', flex: 1 },
  editItemTotal: { fontSize: 12, color: DARK_BROWN, fontWeight: '600', marginTop: 6 },
  removeBtn: { padding: 4 },

  countRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  countBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#F0E8D0',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E5D8C0',
  },
  countVal: { fontSize: 16, fontWeight: '800', color: DARK_BROWN, minWidth: 24, textAlign: 'center' },

  modalTotalsBox: {
    backgroundColor: '#FFF8E8',
    borderRadius: 12,
    padding: 14,
    marginTop: 6,
    borderWidth: 1,
    borderColor: '#F0E0A0',
  },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  totalLabel: { fontSize: 13, color: '#8A6822', fontWeight: '600' },
  totalVal: { fontSize: 13, color: DARK_BROWN, fontWeight: '700' },

  modalFooter: { flexDirection: 'row', gap: 12, marginTop: 16 },
  cancelBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#E5D8C0',
    alignItems: 'center',
  },
  cancelBtnText: { fontSize: 15, fontWeight: '700', color: DARK_BROWN },
  saveBtn: {
    flex: 2,
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: GOLD,
    alignItems: 'center',
  },
  saveBtnText: { fontSize: 15, fontWeight: '800', color: DARK_BROWN },
});
